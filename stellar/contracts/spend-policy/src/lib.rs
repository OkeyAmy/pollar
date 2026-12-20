#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    String, Symbol, Vec,
};

/// Approximate number of Stellar ledgers in 24 hours (~5 seconds per ledger).
pub const LEDGERS_PER_DAY: u32 = 17_280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PolicyError {
    CardAlreadyExists = 1,
    CardNotFound = 2,
    InvalidLimits = 3,
    InvalidExpiry = 4,
    InvalidAmount = 5,
    CardFrozen = 6,
    CardRevoked = 7,
    CardExpired = 8,
    MerchantNotAllowed = 9,
    ExceedsPerTxCap = 10,
    ExceedsDailyCap = 11,
    ExceedsBudget = 12,
    ApprovalRequired = 13,
    ReceiptNotFound = 14,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum CardState {
    Active,
    Frozen,
    Revoked,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CardPolicy {
    pub card_id: Symbol,
    pub owner: Address,
    pub agent_id: Symbol,
    pub budget_stroops: i128,
    pub spent_stroops: i128,
    pub per_tx_cap: i128,
    pub daily_cap: i128,
    pub daily_spent: i128,
    pub daily_window_start: u32,
    pub approval_threshold: i128,
    pub expiry_ledger: u32,
    pub state: CardState,
    pub merchant_allowlist: Vec<Symbol>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SpendReceipt {
    pub seq: u64,
    pub card_id: Symbol,
    pub owner: Address,
    pub agent_id: Symbol,
    pub merchant_id: Symbol,
    pub amount_stroops: i128,
    pub payment_tx_hash: BytesN<32>,
    pub memo: String,
    pub ledger: u32,
    pub owner_approved: bool,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Card(Symbol),
    Receipt(u64),
    ReceiptCount,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CardRegistered {
    #[topic]
    pub card_id: Symbol,
    pub owner: Address,
    pub agent_id: Symbol,
    pub budget_stroops: i128,
    pub expiry_ledger: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChargeAuthorized {
    #[topic]
    pub card_id: Symbol,
    pub seq: u64,
    pub merchant_id: Symbol,
    pub amount_stroops: i128,
    pub payment_tx_hash: BytesN<32>,
    pub owner_approved: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CardStateChanged {
    #[topic]
    pub card_id: Symbol,
    pub state: CardState,
}

#[contract]
pub struct SpendPolicyContract;

#[contractimpl]
impl SpendPolicyContract {
    /// Register a new programmable agent spend card on-chain.
    ///
    /// Enforces `0 <= approval_threshold <= per_tx_cap <= daily_cap <= budget_stroops`
    /// and `expiry_ledger > current_ledger`.
    #[allow(clippy::too_many_arguments)]
    pub fn register_card(
        env: Env,
        card_id: Symbol,
        owner: Address,
        agent_id: Symbol,
        budget_stroops: i128,
        per_tx_cap: i128,
        daily_cap: i128,
        approval_threshold: i128,
        expiry_ledger: u32,
        merchant_allowlist: Vec<Symbol>,
    ) -> Result<CardPolicy, PolicyError> {
        owner.require_auth();

        let key = DataKey::Card(card_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(PolicyError::CardAlreadyExists);
        }

        if budget_stroops <= 0
            || per_tx_cap <= 0
            || daily_cap <= 0
            || approval_threshold < 0
            || approval_threshold > per_tx_cap
            || per_tx_cap > daily_cap
            || daily_cap > budget_stroops
        {
            return Err(PolicyError::InvalidLimits);
        }

        let current_ledger = env.ledger().sequence();
        if expiry_ledger <= current_ledger {
            return Err(PolicyError::InvalidExpiry);
        }

        let policy = CardPolicy {
            card_id: card_id.clone(),
            owner: owner.clone(),
            agent_id: agent_id.clone(),
            budget_stroops,
            spent_stroops: 0,
            per_tx_cap,
            daily_cap,
            daily_spent: 0,
            daily_window_start: current_ledger,
            approval_threshold,
            expiry_ledger,
            state: CardState::Active,
            merchant_allowlist,
        };

        env.storage().persistent().set(&key, &policy);

        CardRegistered {
            card_id,
            owner,
            agent_id,
            budget_stroops,
            expiry_ledger,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Authorize and record a charge against a registered spend card.
    ///
    /// Checks kill switch / freeze state, expiry, merchant allowlist, per-tx cap,
    /// rolling 24h daily cap, total budget, and approval threshold. Emits a
    /// `ChargeAuthorized` event and stores a verifiable `SpendReceipt` with a
    /// gapless monotonic sequence number starting at 1.
    pub fn authorize_charge(
        env: Env,
        card_id: Symbol,
        merchant_id: Symbol,
        amount_stroops: i128,
        payment_tx_hash: BytesN<32>,
        memo: String,
        owner_approved: bool,
    ) -> Result<SpendReceipt, PolicyError> {
        if amount_stroops <= 0 {
            return Err(PolicyError::InvalidAmount);
        }

        let key = DataKey::Card(card_id.clone());
        let mut policy: CardPolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PolicyError::CardNotFound)?;

        match policy.state {
            CardState::Frozen => return Err(PolicyError::CardFrozen),
            CardState::Revoked => return Err(PolicyError::CardRevoked),
            CardState::Active => {}
        }

        let current_ledger = env.ledger().sequence();
        if current_ledger > policy.expiry_ledger {
            return Err(PolicyError::CardExpired);
        }

        if !policy.merchant_allowlist.is_empty() && !policy.merchant_allowlist.contains(&merchant_id)
        {
            return Err(PolicyError::MerchantNotAllowed);
        }

        if amount_stroops > policy.per_tx_cap {
            return Err(PolicyError::ExceedsPerTxCap);
        }

        if amount_stroops > policy.approval_threshold {
            if !owner_approved {
                return Err(PolicyError::ApprovalRequired);
            }
            policy.owner.require_auth();
        }

        // Roll the 24-hour ledger window if elapsed.
        if current_ledger.saturating_sub(policy.daily_window_start) >= LEDGERS_PER_DAY {
            policy.daily_spent = 0;
            policy.daily_window_start = current_ledger;
        }

        let next_daily = policy
            .daily_spent
            .checked_add(amount_stroops)
            .ok_or(PolicyError::ExceedsDailyCap)?;
        if next_daily > policy.daily_cap {
            return Err(PolicyError::ExceedsDailyCap);
        }

        let next_spent = policy
            .spent_stroops
            .checked_add(amount_stroops)
            .ok_or(PolicyError::ExceedsBudget)?;
        if next_spent > policy.budget_stroops {
            return Err(PolicyError::ExceedsBudget);
        }

        policy.daily_spent = next_daily;
        policy.spent_stroops = next_spent;
        env.storage().persistent().set(&key, &policy);

        let next_seq: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ReceiptCount)
            .unwrap_or(0u64)
            + 1;
        env.storage()
            .instance()
            .set(&DataKey::ReceiptCount, &next_seq);

        let receipt = SpendReceipt {
            seq: next_seq,
            card_id: card_id.clone(),
            owner: policy.owner.clone(),
            agent_id: policy.agent_id.clone(),
            merchant_id: merchant_id.clone(),
            amount_stroops,
            payment_tx_hash: payment_tx_hash.clone(),
            memo,
            ledger: current_ledger,
            owner_approved,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Receipt(next_seq), &receipt);

        ChargeAuthorized {
            card_id,
            seq: next_seq,
            merchant_id,
            amount_stroops,
            payment_tx_hash,
            owner_approved,
        }
        .publish(&env);

        Ok(receipt)
    }

    /// Freeze (pause) an active spend card. Can be unfrozen later by the owner.
    pub fn freeze_card(env: Env, card_id: Symbol) -> Result<CardPolicy, PolicyError> {
        let key = DataKey::Card(card_id.clone());
        let mut policy: CardPolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PolicyError::CardNotFound)?;
        policy.owner.require_auth();

        if policy.state == CardState::Revoked {
            return Err(PolicyError::CardRevoked);
        }
        policy.state = CardState::Frozen;
        env.storage().persistent().set(&key, &policy);

        CardStateChanged {
            card_id,
            state: CardState::Frozen,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Resume a frozen spend card. Cannot unfreeze a permanently revoked card.
    pub fn unfreeze_card(env: Env, card_id: Symbol) -> Result<CardPolicy, PolicyError> {
        let key = DataKey::Card(card_id.clone());
        let mut policy: CardPolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PolicyError::CardNotFound)?;
        policy.owner.require_auth();

        if policy.state == CardState::Revoked {
            return Err(PolicyError::CardRevoked);
        }
        policy.state = CardState::Active;
        env.storage().persistent().set(&key, &policy);

        CardStateChanged {
            card_id,
            state: CardState::Active,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Permanently revoke a spend card (kill switch). Irreversible.
    pub fn revoke_card(env: Env, card_id: Symbol) -> Result<CardPolicy, PolicyError> {
        let key = DataKey::Card(card_id.clone());
        let mut policy: CardPolicy = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PolicyError::CardNotFound)?;
        policy.owner.require_auth();

        policy.state = CardState::Revoked;
        env.storage().persistent().set(&key, &policy);

        CardStateChanged {
            card_id,
            state: CardState::Revoked,
        }
        .publish(&env);

        Ok(policy)
    }

    /// Fetch a registered spend card policy.
    pub fn get_card(env: Env, card_id: Symbol) -> Result<CardPolicy, PolicyError> {
        env.storage()
            .persistent()
            .get(&DataKey::Card(card_id))
            .ok_or(PolicyError::CardNotFound)
    }

    /// Fetch a verifiable spend receipt by its 1-based sequence number.
    pub fn get_receipt(env: Env, seq: u64) -> Result<SpendReceipt, PolicyError> {
        env.storage()
            .persistent()
            .get(&DataKey::Receipt(seq))
            .ok_or(PolicyError::ReceiptNotFound)
    }

    /// Return total number of receipts recorded by this contract.
    pub fn receipt_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::ReceiptCount)
            .unwrap_or(0u64)
    }

    /// Return remaining budget in stroops for a card.
    pub fn remaining_budget(env: Env, card_id: Symbol) -> Result<i128, PolicyError> {
        let policy = Self::get_card(env, card_id)?;
        Ok(policy.budget_stroops - policy.spent_stroops)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        symbol_short,
        testutils::{Address as _, Ledger},
        vec, BytesN, Env, String,
    };

    const ONE_USDC: i128 = 10_000_000; // 7 decimals (Stellar stroops)

    fn setup() -> (Env, SpendPolicyContractClient<'static>, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| {
            li.sequence_number = 1_000;
        });
        let contract_id = env.register(SpendPolicyContract, ());
        let client = SpendPolicyContractClient::new(&env, &contract_id);
        let owner = Address::generate(&env);
        (env, client, owner)
    }

    fn tx_hash(env: &Env, byte: u8) -> BytesN<32> {
        BytesN::from_array(env, &[byte; 32])
    }

    #[test]
    fn register_and_auto_approve_charge_records_gapless_receipts() {
        let (env, client, owner) = setup();
        let card_id = symbol_short!("crd_1");
        let agent_id = symbol_short!("scout");
        let allowlist = vec![&env, symbol_short!("mch_exa"), symbol_short!("mch_fc")];

        let policy = client.register_card(
            &card_id,
            &owner,
            &agent_id,
            &(25 * ONE_USDC),
            &(5 * ONE_USDC),
            &(10 * ONE_USDC),
            &(3 * ONE_USDC),
            &100_000,
            &allowlist,
        );
        assert_eq!(policy.state, CardState::Active);
        assert_eq!(client.remaining_budget(&card_id), 25 * ONE_USDC);

        let r1 = client.authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(2 * ONE_USDC),
            &tx_hash(&env, 0xaa),
            &String::from_str(&env, "TBL:charge_01"),
            &false,
        );
        assert_eq!(r1.seq, 1);
        assert_eq!(r1.amount_stroops, 2 * ONE_USDC);
        assert!(!r1.owner_approved);

        let r2 = client.authorize_charge(
            &card_id,
            &symbol_short!("mch_fc"),
            &(3 * ONE_USDC),
            &tx_hash(&env, 0xbb),
            &String::from_str(&env, "TBL:charge_02"),
            &false,
        );
        assert_eq!(r2.seq, 2);
        assert_eq!(client.receipt_count(), 2);
        assert_eq!(client.remaining_budget(&card_id), 20 * ONE_USDC);
        assert_eq!(client.get_receipt(&1).payment_tx_hash, tx_hash(&env, 0xaa));
        assert_eq!(client.get_receipt(&2).payment_tx_hash, tx_hash(&env, 0xbb));
    }

    #[test]
    fn enforces_approval_threshold_and_owner_approval() {
        let (env, client, owner) = setup();
        let card_id = symbol_short!("crd_2");
        let allowlist = vec![&env, symbol_short!("mch_exa")];

        client.register_card(
            &card_id,
            &owner,
            &symbol_short!("scout"),
            &(25 * ONE_USDC),
            &(5 * ONE_USDC),
            &(10 * ONE_USDC),
            &(3 * ONE_USDC),
            &100_000,
            &allowlist,
        );

        let denied = client.try_authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(4 * ONE_USDC),
            &tx_hash(&env, 0x01),
            &String::from_str(&env, "TBL:over_thresh"),
            &false,
        );
        assert_eq!(denied, Err(Ok(PolicyError::ApprovalRequired)));

        let approved = client.authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(4 * ONE_USDC),
            &tx_hash(&env, 0x02),
            &String::from_str(&env, "TBL:approved"),
            &true,
        );
        assert!(approved.owner_approved);
        assert_eq!(approved.seq, 1);
    }

    #[test]
    fn enforces_allowlist_caps_and_daily_rollover() {
        let (env, client, owner) = setup();
        let card_id = symbol_short!("crd_3");
        let allowlist = vec![&env, symbol_short!("mch_exa")];

        client.register_card(
            &card_id,
            &owner,
            &symbol_short!("scout"),
            &(15 * ONE_USDC),
            &(5 * ONE_USDC),
            &(8 * ONE_USDC),
            &(5 * ONE_USDC),
            &200_000,
            &allowlist,
        );

        // Merchant not in allowlist
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_bad"),
                &ONE_USDC,
                &tx_hash(&env, 0x10),
                &String::from_str(&env, "TBL:bad"),
                &false,
            ),
            Err(Ok(PolicyError::MerchantNotAllowed))
        );

        // Exceeds per-tx cap
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_exa"),
                &(6 * ONE_USDC),
                &tx_hash(&env, 0x11),
                &String::from_str(&env, "TBL:cap"),
                &false,
            ),
            Err(Ok(PolicyError::ExceedsPerTxCap))
        );

        // Charge 5 USDC, then 4 USDC -> exceeds 8 USDC daily cap
        client.authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(5 * ONE_USDC),
            &tx_hash(&env, 0x12),
            &String::from_str(&env, "TBL:day1_a"),
            &false,
        );
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_exa"),
                &(4 * ONE_USDC),
                &tx_hash(&env, 0x13),
                &String::from_str(&env, "TBL:day1_b"),
                &false,
            ),
            Err(Ok(PolicyError::ExceedsDailyCap))
        );

        // Advance ledger by 24h -> daily window resets
        env.ledger().with_mut(|li| {
            li.sequence_number += LEDGERS_PER_DAY;
        });
        client.authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(5 * ONE_USDC),
            &tx_hash(&env, 0x14),
            &String::from_str(&env, "TBL:day2_a"),
            &false,
        );
        client.authorize_charge(
            &card_id,
            &symbol_short!("mch_exa"),
            &(3 * ONE_USDC),
            &tx_hash(&env, 0x15),
            &String::from_str(&env, "TBL:day2_b"),
            &false,
        );

        // Remaining budget is 2 USDC -> charging 3 USDC exceeds total budget
        env.ledger().with_mut(|li| {
            li.sequence_number += LEDGERS_PER_DAY;
        });
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_exa"),
                &(3 * ONE_USDC),
                &tx_hash(&env, 0x16),
                &String::from_str(&env, "TBL:budget"),
                &false,
            ),
            Err(Ok(PolicyError::ExceedsBudget))
        );
    }

    #[test]
    fn enforces_freeze_unfreeze_revoke_and_expiry() {
        let (env, client, owner) = setup();
        let card_id = symbol_short!("crd_4");

        client.register_card(
            &card_id,
            &owner,
            &symbol_short!("scout"),
            &(10 * ONE_USDC),
            &(5 * ONE_USDC),
            &(10 * ONE_USDC),
            &(5 * ONE_USDC),
            &5_000,
            &vec![&env],
        );

        // Freeze blocks charges
        client.freeze_card(&card_id);
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_any"),
                &ONE_USDC,
                &tx_hash(&env, 0x20),
                &String::from_str(&env, "TBL:frozen"),
                &false,
            ),
            Err(Ok(PolicyError::CardFrozen))
        );

        // Unfreeze restores charges
        client.unfreeze_card(&card_id);
        let ok = client.authorize_charge(
            &card_id,
            &symbol_short!("mch_any"),
            &ONE_USDC,
            &tx_hash(&env, 0x21),
            &String::from_str(&env, "TBL:unfrozen"),
            &false,
        );
        assert_eq!(ok.seq, 1);

        // Expiry blocks charges
        env.ledger().with_mut(|li| {
            li.sequence_number = 5_001;
        });
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_any"),
                &ONE_USDC,
                &tx_hash(&env, 0x22),
                &String::from_str(&env, "TBL:expired"),
                &false,
            ),
            Err(Ok(PolicyError::CardExpired))
        );

        // Revoke is permanent
        client.revoke_card(&card_id);
        assert_eq!(
            client.try_unfreeze_card(&card_id),
            Err(Ok(PolicyError::CardRevoked))
        );
        assert_eq!(
            client.try_authorize_charge(
                &card_id,
                &symbol_short!("mch_any"),
                &ONE_USDC,
                &tx_hash(&env, 0x23),
                &String::from_str(&env, "TBL:revoked"),
                &false,
            ),
            Err(Ok(PolicyError::CardRevoked))
        );
    }

    #[test]
    fn rejects_invalid_limit_hierarchy_and_duplicate_card() {
        let (env, client, owner) = setup();
        let card_id = symbol_short!("crd_5");

        // approval_threshold > per_tx_cap
        assert_eq!(
            client.try_register_card(
                &card_id,
                &owner,
                &symbol_short!("scout"),
                &(25 * ONE_USDC),
                &(5 * ONE_USDC),
                &(10 * ONE_USDC),
                &(6 * ONE_USDC),
                &50_000,
                &vec![&env],
            ),
            Err(Ok(PolicyError::InvalidLimits))
        );

        // Valid registration
        client.register_card(
            &card_id,
            &owner,
            &symbol_short!("scout"),
            &(25 * ONE_USDC),
            &(5 * ONE_USDC),
            &(10 * ONE_USDC),
            &(3 * ONE_USDC),
            &50_000,
            &vec![&env],
        );

        // Duplicate registration rejected
        assert_eq!(
            client.try_register_card(
                &card_id,
                &owner,
                &symbol_short!("scout"),
                &(25 * ONE_USDC),
                &(5 * ONE_USDC),
                &(10 * ONE_USDC),
                &(3 * ONE_USDC),
                &50_000,
                &vec![&env],
            ),
            Err(Ok(PolicyError::CardAlreadyExists))
        );
    }
}
