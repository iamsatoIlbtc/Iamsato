import { describe, expect, it } from "vitest";
import { describeAudit, settingInput } from "./admin";

describe("settingInput", () => {
  it("accepts the two editable settings in range", () => {
    expect(
      settingInput.safeParse({ key: "min_agent_stake_coal", value: "10000" }),
    ).toMatchObject({ success: true, data: { value: 10000 } });
    expect(
      settingInput.safeParse({ key: "stake_unlock_seconds", value: "604800" })
        .success,
    ).toBe(true);
  });
  it("refuses other keys, junk and out-of-range numbers", () => {
    expect(
      settingInput.safeParse({ key: "epoch_genesis_at", value: "1" }).success,
    ).toBe(false);
    expect(
      settingInput.safeParse({ key: "min_agent_stake_coal", value: "-1" })
        .success,
    ).toBe(false);
    expect(
      settingInput.safeParse({ key: "min_agent_stake_coal", value: "1e9" })
        .success,
    ).toBe(false);
    expect(
      settingInput.safeParse({
        key: "min_agent_stake_coal",
        value: "1000000001",
      }).success,
    ).toBe(false);
    expect(
      settingInput.safeParse({ key: "stake_unlock_seconds", value: "31536001" })
        .success,
    ).toBe(false);
  });
});

describe("describeAudit", () => {
  it("shows old and new values for a setting change", () => {
    expect(
      describeAudit("protocol_setting_changed", { old: 10000, new: 5000 }),
    ).toBe("10000 to 5000");
  });
  it("lists moderation details without the author id", () => {
    expect(
      describeAudit("forum_threads_moderated", {
        pinned: true,
        author_id: "x",
      }),
    ).toBe("pinned: true");
  });
});
