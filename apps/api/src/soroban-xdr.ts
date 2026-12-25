/**
 * Minimal zero-dependency Stellar StrKey, Ed25519 key derivation, and Soroban
 * XDR codec for invoking `SpendPolicyContract.authorize_charge`.
 */
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const STRKEY_VERSION_CONTRACT = 2 << 3; // 'C'
const STRKEY_VERSION_ACCOUNT = 6 << 3; // 'G'
const STRKEY_VERSION_SEED = 18 << 3; // 'S'

function crc16Xmodem(buf: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function decodeBase32(input: string): Buffer {
  const clean = input.trim().toUpperCase().replace(/=+$/, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]!);
    if (idx < 0) throw new Error("Invalid StrKey base32 character.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

function encodeBase32(buf: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(value >>> bits) & 31]!;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]!;
  return out;
}

export function encodeStrKey(version: "C" | "G" | "S", payload: Uint8Array): string {
  if (payload.length !== 32) throw new Error("StrKey payload must be 32 bytes.");
  const verByte =
    version === "C"
      ? STRKEY_VERSION_CONTRACT
      : version === "G"
        ? STRKEY_VERSION_ACCOUNT
        : STRKEY_VERSION_SEED;
  const raw = Buffer.alloc(35);
  raw[0] = verByte;
  Buffer.from(payload).copy(raw, 1);
  const crc = crc16Xmodem(raw.subarray(0, 33));
  raw[33] = crc & 0xff;
  raw[34] = (crc >>> 8) & 0xff;
  return encodeBase32(raw);
}

export function decodeStrKey(expected: "C" | "G" | "S", key: string): Buffer {
  const raw = decodeBase32(key);
  if (raw.length !== 35) throw new Error(`Invalid Stellar ${expected}-key length.`);
  const expectedVer =
    expected === "C"
      ? STRKEY_VERSION_CONTRACT
      : expected === "G"
        ? STRKEY_VERSION_ACCOUNT
        : STRKEY_VERSION_SEED;
  if (raw[0] !== expectedVer) {
    throw new Error(`Unexpected StrKey version for ${expected}-key.`);
  }
  const actualCrc = raw[33]! | (raw[34]! << 8);
  const expectedCrc = crc16Xmodem(raw.subarray(0, 33));
  if (actualCrc !== expectedCrc) {
    throw new Error(`Invalid StrKey checksum for ${expected}-key.`);
  }
  return Buffer.from(raw.subarray(1, 33));
}

export interface OperatorKeypair {
  publicKey: Buffer;
  address: string;
  privateKey: KeyObject;
}

export function deriveOperatorKeypair(secretSeed: string): OperatorKeypair {
  const seed = decodeStrKey("S", secretSeed);
  const der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  const publicKey = Buffer.from(spki.subarray(spki.length - 32));
  return {
    publicKey,
    address: encodeStrKey("G", publicKey),
    privateKey,
  };
}

function u32(val: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(val >>> 0, 0);
  return b;
}

function i64(val: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64BE(val, 0);
  return b;
}

function u64(val: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(val, 0);
  return b;
}

function xdrOpaque(bytes: Uint8Array): Buffer {
  const pad = (4 - (bytes.length % 4)) % 4;
  return Buffer.concat([u32(bytes.length), Buffer.from(bytes), Buffer.alloc(pad)]);
}

function xdrString(text: string): Buffer {
  return xdrOpaque(Buffer.from(text, "utf8"));
}

function sanitizeSymbol(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 32);
  if (!cleaned) throw new Error("Soroban Symbol cannot be empty.");
  return cleaned;
}

export function scvBool(val: boolean): Buffer {
  return Buffer.concat([u32(0), u32(val ? 1 : 0)]);
}

export function scvU64(val: bigint): Buffer {
  return Buffer.concat([u32(5), u64(val)]);
}

export function scvI128(val: bigint): Buffer {
  const mask64 = (1n << 64n) - 1n;
  const lo = val & mask64;
  const hi = val >> 64n;
  return Buffer.concat([u32(10), i64(hi), u64(lo)]);
}

export function scvBytes32(bytes: Uint8Array): Buffer {
  if (bytes.length !== 32) throw new Error("payment_tx_hash must be 32 bytes.");
  return Buffer.concat([u32(13), xdrOpaque(bytes)]);
}

export function scvString(val: string): Buffer {
  return Buffer.concat([u32(14), xdrString(val)]);
}

export function scvSymbol(val: string): Buffer {
  return Buffer.concat([u32(15), xdrString(sanitizeSymbol(val))]);
}

export function hexToBytes32(hex: string): Buffer {
  const trimmed = hex.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error("Expected 64-character hex Horizon payment_tx_hash.");
  }
  return Buffer.from(trimmed, "hex");
}

export function encodeAccountLedgerKeyXdr(publicKey: Uint8Array): string {
  return Buffer.concat([u32(0), u32(0), Buffer.from(publicKey)]).toString("base64");
}

export function encodeAccountEntryDataXdr(publicKey: Uint8Array, seqNum: bigint): string {
  return Buffer.concat([
    u32(0),
    u32(0),
    Buffer.from(publicKey),
    i64(100_000_000n),
    i64(seqNum),
    u32(0),
    u32(0),
    u32(0),
    Buffer.from([1, 0, 0, 0]),
    u32(0),
  ]).toString("base64");
}

export function decodeAccountSequenceXdr(xdrBase64: string, publicKey: Uint8Array): bigint {
  const buf = Buffer.from(xdrBase64, "base64");
  const idx = buf.indexOf(Buffer.from(publicKey));
  if (idx < 0 || idx + 48 > buf.length) {
    throw new Error("Could not locate operator account sequence in LedgerEntry XDR.");
  }
  return buf.readBigInt64BE(idx + 40);
}

export interface AuthorizeChargeXdrParams {
  operator: OperatorKeypair;
  contractHash: Uint8Array;
  sequenceNumber: bigint;
  feeStroops: number;
  maxTimeUnixSec: bigint;
  networkPassphrase: string;
  cardId: string;
  merchantId: string;
  amountStroops: bigint;
  paymentTxHash: Uint8Array;
  memo: string;
  ownerApproved: boolean;
  authEntriesBase64?: string[];
  sorobanTransactionDataBase64?: string;
  signEnvelope: boolean;
}

export function buildAuthorizeChargeEnvelope(params: AuthorizeChargeXdrParams): {
  envelopeXdr: string;
  txHashHex: string;
} {
  const args = [
    scvSymbol(params.cardId),
    scvSymbol(params.merchantId),
    scvI128(params.amountStroops),
    scvBytes32(params.paymentTxHash),
    scvString(params.memo),
    scvBool(params.ownerApproved),
  ];
  const authBuffers = (params.authEntriesBase64 ?? []).map((b64) => Buffer.from(b64, "base64"));
  const opBody = Buffer.concat([
    u32(0), // sourceAccount: None
    u32(24), // INVOKE_HOST_FUNCTION
    u32(0), // HOST_FUNCTION_TYPE_INVOKE_CONTRACT
    u32(1), // SC_ADDRESS_TYPE_CONTRACT
    Buffer.from(params.contractHash),
    xdrString("authorize_charge"),
    u32(args.length),
    ...args,
    u32(authBuffers.length),
    ...authBuffers,
  ]);
  const txExt = params.sorobanTransactionDataBase64
    ? Buffer.concat([u32(1), Buffer.from(params.sorobanTransactionDataBase64, "base64")])
    : u32(0);

  const txBytes = Buffer.concat([
    u32(0), // KEY_TYPE_ED25519
    params.operator.publicKey,
    u32(params.feeStroops),
    i64(params.sequenceNumber),
    u32(1), // PRECOND_TIME
    u64(0n),
    u64(params.maxTimeUnixSec),
    u32(0), // MEMO_NONE
    u32(1), // 1 operation
    opBody,
    txExt,
  ]);

  const networkId = createHash("sha256").update(params.networkPassphrase, "utf8").digest();
  const sigPayload = Buffer.concat([networkId, u32(2), txBytes]);
  const txHash = createHash("sha256").update(sigPayload).digest();

  if (!params.signEnvelope) {
    const unsigned = Buffer.concat([u32(2), txBytes, u32(0)]);
    return { envelopeXdr: unsigned.toString("base64"), txHashHex: txHash.toString("hex") };
  }

  const signature = sign(null, txHash, params.operator.privateKey);
  const hint = params.operator.publicKey.subarray(28, 32);
  const signed = Buffer.concat([u32(2), txBytes, u32(1), hint, xdrOpaque(signature)]);
  return { envelopeXdr: signed.toString("base64"), txHashHex: txHash.toString("hex") };
}

export function encodeSpendReceiptScValXdr(input: {
  seq: bigint;
  cardId: string;
  merchantId: string;
  amountStroops: bigint;
  paymentTxHashHex: string;
  memo: string;
  ownerApproved: boolean;
}): string {
  const entries: Array<[Buffer, Buffer]> = [
    [scvSymbol("amount_stroops"), scvI128(input.amountStroops)],
    [scvSymbol("card_id"), scvSymbol(input.cardId)],
    [scvSymbol("memo"), scvString(input.memo)],
    [scvSymbol("merchant_id"), scvSymbol(input.merchantId)],
    [scvSymbol("owner_approved"), scvBool(input.ownerApproved)],
    [scvSymbol("payment_tx_hash"), scvBytes32(hexToBytes32(input.paymentTxHashHex))],
    [scvSymbol("seq"), scvU64(input.seq)],
  ];
  return Buffer.concat([
    u32(17), // SCV_MAP
    u32(1), // present
    u32(entries.length),
    ...entries.flatMap(([k, v]) => [k, v]),
  ]).toString("base64");
}

function readScVal(buf: Buffer, offset: number): { val: unknown; next: number } {
  const kind = buf.readUInt32BE(offset);
  let pos = offset + 4;
  if (kind === 0) return { val: buf.readUInt32BE(pos) !== 0, next: pos + 4 };
  if (kind === 1) return { val: null, next: pos };
  if (kind === 2) return { val: null, next: pos + 8 };
  if (kind === 3 || kind === 4) return { val: buf.readUInt32BE(pos), next: pos + 4 };
  if (kind === 5 || kind === 7 || kind === 8) {
    return { val: buf.readBigUInt64BE(pos), next: pos + 8 };
  }
  if (kind === 6) return { val: buf.readBigInt64BE(pos), next: pos + 8 };
  if (kind === 9 || kind === 10) return { val: null, next: pos + 16 };
  if (kind === 11 || kind === 12) return { val: null, next: pos + 32 };
  if (kind === 13 || kind === 14 || kind === 15) {
    const len = buf.readUInt32BE(pos);
    const pad = (4 - (len % 4)) % 4;
    const slice = buf.subarray(pos + 4, pos + 4 + len);
    const val = kind === 13 ? slice : slice.toString("utf8");
    return { val, next: pos + 4 + len + pad };
  }
  if (kind === 16) {
    const present = buf.readUInt32BE(pos);
    pos += 4;
    if (!present) return { val: [], next: pos };
    const count = buf.readUInt32BE(pos);
    pos += 4;
    for (let i = 0; i < count; i += 1) pos = readScVal(buf, pos).next;
    return { val: [], next: pos };
  }
  if (kind === 17) {
    const present = buf.readUInt32BE(pos);
    pos += 4;
    const map = new Map<string, unknown>();
    if (!present) return { val: map, next: pos };
    const count = buf.readUInt32BE(pos);
    pos += 4;
    for (let i = 0; i < count; i += 1) {
      const k = readScVal(buf, pos);
      const v = readScVal(buf, k.next);
      if (typeof k.val === "string") map.set(k.val, v.val);
      pos = v.next;
    }
    return { val: map, next: pos };
  }
  if (kind === 18) {
    const addrKind = buf.readUInt32BE(pos);
    return { val: null, next: pos + 4 + (addrKind === 0 ? 36 : 32) };
  }
  throw new Error(`Unsupported SCVal discriminant ${kind}.`);
}

export function decodeReceiptSeqFromScValXdr(xdrBase64: string): number {
  const { val } = readScVal(Buffer.from(xdrBase64, "base64"), 0);
  if (typeof val === "bigint") return Number(val);
  if (typeof val === "number") return val;
  if (val instanceof Map) {
    const seq = val.get("seq");
    if (typeof seq === "bigint" || typeof seq === "number") return Number(seq);
  }
  throw new Error("SpendReceipt SCVal did not contain a numeric `seq` field.");
}
