/** 认证错误识别单测：覆盖“账号已存在”错误码、文案兜底与错误码透传。 */
import { describe, expect, it } from "vitest";
import {
  AuthFailure,
  findDuplicateAccountField,
  findLoginCaptchaChallenge,
  toAuthFailure,
} from "./authErrors";

function codedError(message: string, code: number): Error {
  return Object.assign(new Error(message), { code });
}

describe("findDuplicateAccountField", () => {
  it("maps backend duplicate codes to the conflicting channel", () => {
    expect(findDuplicateAccountField(codedError("用户名已存在", 5033020))).toBe("account");
    expect(findDuplicateAccountField(codedError("手机号已存在", 5033030))).toBe("phone");
    expect(findDuplicateAccountField(codedError("邮箱已存在", 5033040))).toBe("email");
  });

  it("falls back to server messages when the code is missing", () => {
    expect(findDuplicateAccountField(new Error("用户名已存在"))).toBe("account");
    expect(findDuplicateAccountField(new Error("Phone number already exists"))).toBe("phone");
    expect(findDuplicateAccountField("Email already exists")).toBe("email");
  });

  it("ignores unrelated authentication failures", () => {
    expect(findDuplicateAccountField(codedError("账号或者密码错误", 5010100))).toBeNull();
    expect(findDuplicateAccountField(new Error("验证码错误"))).toBeNull();
    expect(findDuplicateAccountField(null)).toBeNull();
  });
});

describe("toAuthFailure", () => {
  it("preserves the server code and duplicate field", () => {
    const failure = toAuthFailure(codedError("用户名已存在", 5033020), "注册失败");
    expect(failure).toBeInstanceOf(AuthFailure);
    expect(failure.code).toBe(5033020);
    expect(failure.duplicateField).toBe("account");
    expect(failure.message).toBe("用户名已存在");
  });

  it("keeps an already normalized failure unchanged", () => {
    const original = new AuthFailure("该账号已存在", { duplicateField: "account" });
    expect(toAuthFailure(original, "注册失败")).toBe(original);
  });

  it("uses the fallback only when the error carries no message", () => {
    expect(toAuthFailure(undefined, "注册失败").message).toBe("注册失败");
    expect(toAuthFailure({ code: 5033020 }, "注册失败").duplicateField).toBe("account");
  });

  it("preserves login 1-RTT captcha challenge kinds from codes and messages", () => {
    expect(findLoginCaptchaChallenge(codedError("需要图形验证码", 5015040))).toBe("required");
    expect(findLoginCaptchaChallenge(codedError("图形验证码错误", 5015050))).toBe("invalid");
    expect(findLoginCaptchaChallenge(codedError("图形验证码已过期", 5015060))).toBe("expired");
    expect(findLoginCaptchaChallenge(new Error("CAPTCHA_REQUIRED"))).toBe("required");
    expect(findLoginCaptchaChallenge(new Error("验证码错误"))).toBe("invalid");
    expect(findLoginCaptchaChallenge(new Error("验证码已过期"))).toBe("expired");
    expect(findLoginCaptchaChallenge(codedError("密码错误", 5010100))).toBeNull();

    const failure = toAuthFailure(codedError("图形验证码错误", 5015050), "登录失败");
    expect(failure.code).toBe(5015050);
    expect(failure.captchaChallenge).toBe("invalid");
  });
});
