/** 认证错误归一化：识别服务端“账号已存在”与“登录图形验证码挑战”业务错误码，供登录页做可行动引导。 */
export type DuplicateAccountField = "account" | "phone" | "email";
export type LoginCaptchaChallengeKind = "required" | "invalid" | "expired";

export interface AuthFailureInit {
  code?: number | null;
  duplicateField?: DuplicateAccountField | null;
  captchaChallenge?: LoginCaptchaChallengeKind | null;
}

/** 保留服务端业务错误码的认证失败，避免页面只能拿到被改写过的文案。 */
export class AuthFailure extends Error {
  readonly code: number | null;
  readonly duplicateField: DuplicateAccountField | null;
  readonly captchaChallenge: LoginCaptchaChallengeKind | null;

  constructor(message: string, init: AuthFailureInit = {}) {
    super(message);
    this.name = "AuthFailure";
    this.code = init.code ?? null;
    this.duplicateField = init.duplicateField ?? null;
    this.captchaChallenge = init.captchaChallenge ?? null;
  }
}

/**
 * 后端 UserCodeDetailEnum 的 DUPLICATE_* 错误码。
 * 完整码 = 业务模型(USER=5) * 1_000_000 + 模块(USER_OPERATION=3) * 10_000 + 详细码 * 10。
 */
const DUPLICATE_ACCOUNT_FIELD_BY_CODE: Record<number, DuplicateAccountField> = {
  5033020: "account",
  5033030: "phone",
  5033040: "email",
};

/**
 * 后端 REQ-0121 密码登录 1-RTT 图形验证码挑战错误码。
 * 完整码 = USER(5) * 1_000_000 + AUTH(01) * 10_000 + detail(504/505/506) * 10。
 */
const LOGIN_CAPTCHA_CHALLENGE_BY_CODE: Record<number, LoginCaptchaChallengeKind> = {
  5015040: "required",
  5015050: "invalid",
  5015060: "expired",
};

/** 错误码缺失时（如网关改写错误）按服务端中英文文案兜底识别。 */
const DUPLICATE_ACCOUNT_MESSAGE_PATTERNS: Array<[DuplicateAccountField, RegExp]> = [
  ["account", /用户名已存在|username already exists/i],
  ["phone", /手机号已存在|phone number already exists/i],
  ["email", /邮箱已存在|email already exists/i],
];

const LOGIN_CAPTCHA_MESSAGE_PATTERNS: Array<[LoginCaptchaChallengeKind, RegExp]> = [
  ["expired", /captcha[_\s-]*expired|验证码已过期/i],
  ["invalid", /captcha[_\s-]*verify[_\s-]*failed|验证码错误|图形验证码.*(?:错误|无效)/i],
  ["required", /captcha[_\s-]*required|请输入(?:图形)?验证码|需要(?:图形)?验证码/i],
];

function numericCodeOf(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "number" && Number.isFinite(code) ? code : null;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

/** 返回注册冲突的具体字段；非“已存在”错误返回 null。 */
export function findDuplicateAccountField(error: unknown): DuplicateAccountField | null {
  if (error instanceof AuthFailure && error.duplicateField) {
    return error.duplicateField;
  }
  const code = numericCodeOf(error);
  if (code !== null) {
    const field = DUPLICATE_ACCOUNT_FIELD_BY_CODE[code];
    if (field) return field;
  }
  const message = messageOf(error);
  if (message) {
    for (const [field, pattern] of DUPLICATE_ACCOUNT_MESSAGE_PATTERNS) {
      if (pattern.test(message)) return field;
    }
  }
  return null;
}

/** 识别登录图形验证码挑战（5015040 必填 / 5015050 错误 / 5015060 过期）。 */
export function findLoginCaptchaChallenge(error: unknown): LoginCaptchaChallengeKind | null {
  if (error instanceof AuthFailure && error.captchaChallenge) {
    return error.captchaChallenge;
  }
  const code = numericCodeOf(error);
  if (code !== null) {
    const kind = LOGIN_CAPTCHA_CHALLENGE_BY_CODE[code];
    if (kind) return kind;
  }
  const message = messageOf(error);
  if (message) {
    for (const [kind, pattern] of LOGIN_CAPTCHA_MESSAGE_PATTERNS) {
      if (pattern.test(message)) return kind;
    }
  }
  return null;
}

/** 把任意异常收敛为带错误码的 AuthFailure，并保留原始文案。 */
export function toAuthFailure(error: unknown, fallback: string): AuthFailure {
  if (error instanceof AuthFailure) return error;
  const message = messageOf(error).trim() || fallback;
  return new AuthFailure(message, {
    code: numericCodeOf(error),
    duplicateField: findDuplicateAccountField(error),
    captchaChallenge: findLoginCaptchaChallenge(error),
  });
}
