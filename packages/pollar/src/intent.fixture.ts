import type { PaymentIntent } from "./index";

/**
 * A valid USDC/Stellar intent. Tests override only the field they assert on,
 * so a change to the default never silently changes unrelated expectations.
 */
export function intent(overrides: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    chargeId: "chg_0123456789abcdef",
    chain: "STELLAR",
    destination: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
    amount: "2.50",
    asset: "USDC",
    memo: "TBL:0123456789abcdef",
    merchantName: "Soroban RPC",
    description: "Soroban RPC starter",
    ...overrides,
  };
}
