/** 后台 getConfig 扁平字段 -> 登录 / 注册渠道与校验规则（与 im-web 保持一致）。 */

export type AuthChannel = "account" | "phone" | "email";
export type RecoveryKind = "both" | "email" | "phone" | "none";

export interface ClientAuthConfig {
  login: AuthChannel[];
  register: AuthChannel[];
  recovery: RecoveryKind;
  mustInviteCode: boolean;
  showInviteCode: boolean;
  enableCaptchaForRegister: boolean;
  requireCaptchaForLogin: boolean;
}

const CHANNEL_MAP: Record<string, AuthChannel> = {
  ACCOUNT: "account",
  PHONE: "phone",
  EMAIL: "email",
};

export function isConfigTrue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function toAuthChannels(raw: readonly string[]): AuthChannel[] {
  const seen = new Set<AuthChannel>();
  const result: AuthChannel[] = [];
  for (const token of raw) {
    const channel = CHANNEL_MAP[token.trim().toUpperCase()];
    if (!channel || seen.has(channel)) continue;
    seen.add(channel);
    result.push(channel);
  }
  return result;
}

function recoveryFromLogin(login: readonly AuthChannel[]): RecoveryKind {
  const phone = login.includes("phone");
  const email = login.includes("email");
  if (phone && email) return "both";
  if (email) return "email";
  if (phone) return "phone";
  return "none";
}

export interface ClientAuthConfigInput {
  login: readonly string[];
  register: readonly string[];
  isMustInviteCode?: string;
  registerInviteCode?: string;
  registerSwitchAccount?: string;
  enableCaptchaForRegister?: string;
  loginCaptchaThreshold?: string;
}

/**
 * 账号注册开关为假时，从同时含其他方式的列表里去掉账号。
 * 只配了账号注册时仍保留账号，避免后台仅开账号注册却无入口。
 */
export function mapClientAuthConfig(input: ClientAuthConfigInput): ClientAuthConfig {
  const login = toAuthChannels(input.login);
  let register = toAuthChannels(input.register);
  if (input.registerSwitchAccount !== undefined && !isConfigTrue(input.registerSwitchAccount)) {
    const rest = register.filter((channel) => channel !== "account");
    if (rest.length > 0) register = rest;
  }
  const mustInviteCode = isConfigTrue(input.isMustInviteCode);
  return {
    login,
    register,
    recovery: recoveryFromLogin(login),
    mustInviteCode,
    showInviteCode: mustInviteCode || isConfigTrue(input.registerInviteCode),
    enableCaptchaForRegister: isConfigTrue(input.enableCaptchaForRegister),
    requireCaptchaForLogin: input.loginCaptchaThreshold?.trim() === "0",
  };
}
