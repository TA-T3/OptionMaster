import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAppUrl,
  isPlainLeftClick,
  matchOptionParam,
  matchUnderlyingParam,
  normalizePathname,
  normalizeSymbolKey,
  parseAppLocation,
} from "../src/utils/routerUtils.ts";

test("normalizePathname maps valid routes and falls back unknown paths to /", () => {
  assert.deepEqual(normalizePathname("/"), { route: "/", isFallback: false });
  assert.deepEqual(normalizePathname("/pulse"), { route: "/pulse", isFallback: false });
  assert.deepEqual(normalizePathname("/Pulse/"), { route: "/pulse", isFallback: false });
  assert.deepEqual(normalizePathname("/screener"), { route: "/screener", isFallback: false });
  assert.deepEqual(normalizePathname("/screener/"), { route: "/screener", isFallback: false });
  assert.deepEqual(normalizePathname("/scanner"), { route: "/scanner", isFallback: false });
  assert.deepEqual(normalizePathname("/Scanner/"), { route: "/scanner", isFallback: false });
  assert.deepEqual(normalizePathname("/PayOff/"), { route: "/payoff", isFallback: false });
  assert.deepEqual(normalizePathname("/validation"), { route: "/validation", isFallback: false });
  assert.deepEqual(normalizePathname("/unknown-page"), { route: "/", isFallback: true });
  assert.deepEqual(normalizePathname(""), { route: "/", isFallback: false });
});

test("parseAppLocation and buildAppUrl round-trip Persian symbols and query params", () => {
  const url = buildAppUrl("/payoff", { u: "اهرم", o: "ضهرم9031" });
  const [pathname, search] = url.split("?");
  const parsed = parseAppLocation(pathname, search ? `?${search}` : "");

  assert.equal(parsed.route, "/payoff");
  assert.equal(parsed.isFallback, false);
  assert.deepEqual(parsed.query, { u: "اهرم", o: "ضهرم9031" });

  assert.equal(buildAppUrl("/screener"), "/screener");
  assert.equal(buildAppUrl("/", { u: "  وبملت  ", o: "" }), "/?u=%D9%88%D8%A8%D9%85%D9%84%D8%AA");
});

test("matchUnderlyingParam and matchOptionParam support ins_code, exact, and Arabic/Persian glyphs", () => {
  const uas = [
    { ins_code: "17914401175772326", symbol: "اهرم" },
    { ins_code: "46348559193224090", symbol: "فولاد" },
    { ins_code: "1001", symbol: "فملی" },
  ];
  assert.equal(matchUnderlyingParam(uas, "اهرم")?.ins_code, "17914401175772326");
  assert.equal(matchUnderlyingParam(uas, "17914401175772326")?.symbol, "اهرم");
  assert.equal(matchUnderlyingParam(uas, "فملي")?.ins_code, "1001"); // Arabic ya -> Persian ye
  assert.equal(matchUnderlyingParam(uas, "ناموجود"), undefined);
  assert.equal(normalizeSymbolKey(" كد "), "کد");

  const chain = [
    {
      call_ins_code: "1110001",
      call_symbol: "ضهرم9031",
      put_ins_code: "1110002",
      put_symbol: "طهرم9031",
    },
  ];
  assert.deepEqual(matchOptionParam(chain, "ضهرم9031"), {
    insCode: "1110001",
    symbol: "ضهرم9031",
  });
  assert.deepEqual(matchOptionParam(chain, "1110002"), {
    insCode: "1110002",
    symbol: "طهرم9031",
  });
  assert.equal(matchOptionParam(chain, "ضهرم9999"), null);
});

test("isPlainLeftClick allows Ctrl/Cmd/Shift/Alt/middle-click native tab opening", () => {
  const base = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };
  assert.equal(isPlainLeftClick(base), true);
  assert.equal(isPlainLeftClick({ ...base, ctrlKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, metaKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, shiftKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, altKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, button: 1 }), false);
  assert.equal(isPlainLeftClick({ ...base, defaultPrevented: true }), false);
});
