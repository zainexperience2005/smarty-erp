import { describe, expect, it } from "vitest";
import { ANY_TARGET, allows, docArea, fullPerms, noPerms, normalizePerms, readOnlyPerms, resolveRule, type ConnectorRule } from "../src/erp/lib/connector-areas";

describe("connector permissions", () => {
  it("maps document types and form labels to areas", () => {
    expect(docArea("Invoice")).toBe("sales");
    expect(docArea("Estimate")).toBe("sales");
    expect(docArea("Bill")).toBe("purchases");
    expect(docArea("purchase order")).toBe("purchases");
    expect(docArea("Transfer")).toBe("banking");
    expect(docArea("Journal entry")).toBe("accounting");
    expect(docArea("something else")).toBe("accounting");
  });

  it("cleans stored permissions", () => {
    const p = normalizePerms({ sales: ["read", "create", "hack"], banking: "read", nope: ["read"] });
    expect(p.sales).toEqual(["read", "create"]);
    expect(p.banking).toEqual([]);
    expect(allows(p, "sales", "create")).toBe(true);
    expect(allows(p, "sales", "delete")).toBe(false);
  });

  it("uses the most specific rule and defaults to full access", () => {
    const rules: ConnectorRule[] = [];
    expect(resolveRule(rules, "u1", "c1").source).toBe("built-in");
    expect(resolveRule(rules, "u1", "c1").perms).toEqual(fullPerms());
    rules.push({ userId: ANY_TARGET, companyId: ANY_TARGET, perms: readOnlyPerms() });
    expect(resolveRule(rules, "u1", "c1").source).toBe("default");
    rules.push({ userId: ANY_TARGET, companyId: "c1", perms: noPerms() });
    expect(resolveRule(rules, "u1", "c1").source).toBe("company");
    expect(resolveRule(rules, "u1", "c2").source).toBe("default");
    rules.push({ userId: "u1", companyId: ANY_TARGET, perms: fullPerms() });
    expect(resolveRule(rules, "u1", "c1").source).toBe("user");
    rules.push({ userId: "u1", companyId: "c1", perms: readOnlyPerms() });
    const r = resolveRule(rules, "u1", "c1");
    expect(r.source).toBe("user-company");
    expect(allows(r.perms, "sales", "create")).toBe(false);
    expect(resolveRule(rules, "u2", "c1").perms).toEqual(noPerms());
  });
});
