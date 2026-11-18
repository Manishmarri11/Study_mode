import { describe, expect, it } from 'vitest';
import {
  accessFromOrigins,
  blockedDomainFor,
  buildSessionRules,
  hasAccess,
  hostMatches,
  loosensRestrictions,
  missingAccess,
  PRIORITY,
  type RuleInput,
} from '../../lib/blocking';
import { DEFAULT_SETTINGS, mergeSettings } from '../../lib/schema';

const PAGE = 'chrome-extension://abc/blocked.html';
const noAccess = { all: false, domains: [] };

function input(over: Partial<RuleInput> = {}): RuleInput {
  return {
    tabIds: [5, 3, 5],
    ruleMode: 'blocklist',
    blocklist: ['reddit.com', 'youtube.com'],
    allowlist: ['wikipedia.org'],
    unlocked: [],
    access: noAccess,
    blockedPageUrl: PAGE,
    ...over,
  };
}

describe('hostMatches', () => {
  it('matches the domain and its subdomains only', () => {
    expect(hostMatches('reddit.com', 'reddit.com')).toBe(true);
    expect(hostMatches('old.reddit.com', 'reddit.com')).toBe(true);
    expect(hostMatches('notreddit.com', 'reddit.com')).toBe(false);
    expect(hostMatches('reddit.com', 'old.reddit.com')).toBe(false);
  });
});

describe('accessFromOrigins', () => {
  it('detects all-urls grants', () => {
    expect(accessFromOrigins(['<all_urls>']).all).toBe(true);
    expect(accessFromOrigins(['*://*/*']).all).toBe(true);
    expect(accessFromOrigins(['http://*/*', 'https://*/*']).all).toBe(true);
    expect(accessFromOrigins(['https://*/*']).all).toBe(false);
  });

  it('parses per-domain patterns', () => {
    const a = accessFromOrigins(['*://*.reddit.com/*', 'https://x.com/*', 'chrome://favicon/*']);
    expect(a.domains.sort()).toEqual(['reddit.com', 'x.com']);
  });

  it('hasAccess covers subdomains of a granted domain', () => {
    const a = { all: false, domains: ['reddit.com'] };
    expect(hasAccess(a, 'old.reddit.com')).toBe(true);
    expect(hasAccess(a, 'youtube.com')).toBe(false);
    expect(missingAccess(a, ['reddit.com', 'youtube.com'])).toEqual(['youtube.com']);
    expect(missingAccess({ all: true, domains: [] }, ['x.com'])).toEqual([]);
  });
});

describe('buildSessionRules: blocklist', () => {
  it('returns nothing without tabs (empty tabIds is invalid in DNR)', () => {
    expect(buildSessionRules(input({ tabIds: [] }))).toEqual([]);
  });

  it('uses block rules when there is no host access', () => {
    const rules = buildSessionRules(input());
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      id: 1,
      priority: PRIORITY.block,
      action: { type: 'block' },
      condition: {
        tabIds: [3, 5],
        resourceTypes: ['main_frame'],
        requestDomains: ['reddit.com', 'youtube.com'],
      },
    });
  });

  it('redirects domains with host access to the block page, blocks the rest', () => {
    const rules = buildSessionRules(input({ access: { all: false, domains: ['reddit.com'] } }));
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatchObject({
      action: { type: 'redirect', redirect: { regexSubstitution: `${PAGE}?url=\\1` } },
      condition: { requestDomains: ['reddit.com'], regexFilter: '^(https?://.+)$' },
    });
    expect(rules[1]).toMatchObject({
      action: { type: 'block' },
      condition: { requestDomains: ['youtube.com'] },
    });
  });

  it('drops unlocked domains and adds a higher-priority allow', () => {
    const rules = buildSessionRules(input({ unlocked: ['reddit.com'] }));
    expect(rules[0]!.condition.requestDomains).toEqual(['youtube.com']);
    expect(rules[1]).toMatchObject({
      priority: PRIORITY.allow,
      action: { type: 'allow' },
      condition: { requestDomains: ['reddit.com'] },
    });
  });

  it('unlocking a subdomain keeps the parent blocked and allows the subdomain', () => {
    const rules = buildSessionRules(input({ unlocked: ['old.reddit.com'] }));
    expect(rules[0]!.condition.requestDomains).toContain('reddit.com');
    expect(rules[1]!.condition.requestDomains).toEqual(['old.reddit.com']);
  });

  it('assigns unique sequential ids', () => {
    const rules = buildSessionRules(
      input({ access: { all: false, domains: ['reddit.com'] }, unlocked: ['x.com'] }),
    );
    expect(rules.map((r) => r.id)).toEqual([1, 2, 3]);
  });
});

describe('buildSessionRules: allowlist', () => {
  it('catch-all redirect (with all-urls access) plus allow rule', () => {
    const rules = buildSessionRules(
      input({ ruleMode: 'allowlist', access: { all: true, domains: [] } }),
    );
    expect(rules[0]).toMatchObject({
      priority: PRIORITY.catchAll,
      action: { type: 'redirect' },
      condition: { regexFilter: '^(https?://.+)$' },
    });
    expect(rules[0]!.condition.requestDomains).toBeUndefined();
    expect(rules[1]).toMatchObject({
      priority: PRIORITY.allow,
      action: { type: 'allow' },
      condition: { requestDomains: ['wikipedia.org'] },
    });
  });

  it('falls back to a block catch-all without all-urls access', () => {
    const rules = buildSessionRules(input({ ruleMode: 'allowlist' }));
    expect(rules[0]!.action).toEqual({ type: 'block' });
  });

  it('includes unlocked domains in the allow rule', () => {
    const rules = buildSessionRules(input({ ruleMode: 'allowlist', unlocked: ['news.com'] }));
    expect(rules[1]!.condition.requestDomains).toEqual(['wikipedia.org', 'news.com']);
  });

  it('allow outranks catch-all', () => {
    expect(PRIORITY.allow).toBeGreaterThan(PRIORITY.catchAll);
    expect(PRIORITY.allow).toBeGreaterThan(PRIORITY.block);
  });
});

describe('blockedDomainFor', () => {
  const bl = ['reddit.com', 'old.reddit.com', 'youtube.com'];

  it('returns the most specific matching blocklist entry', () => {
    expect(blockedDomainFor('https://old.reddit.com/r/x', 'blocklist', bl, [])).toBe(
      'old.reddit.com',
    );
    expect(blockedDomainFor('https://www.reddit.com/', 'blocklist', bl, [])).toBe('reddit.com');
    expect(blockedDomainFor('https://example.com/', 'blocklist', bl, [])).toBeNull();
  });

  it('respects unlocks', () => {
    expect(blockedDomainFor('https://reddit.com/', 'blocklist', bl, [], ['reddit.com'])).toBeNull();
  });

  it('allowlist mode blocks everything not allowed', () => {
    expect(blockedDomainFor('https://www.news.com/a', 'allowlist', [], ['wikipedia.org'])).toBe(
      'news.com',
    );
    expect(
      blockedDomainFor('https://en.wikipedia.org/wiki/X', 'allowlist', [], ['wikipedia.org']),
    ).toBeNull();
  });

  it('ignores non-http URLs', () => {
    expect(blockedDomainFor('chrome://settings', 'allowlist', [], [])).toBeNull();
    expect(blockedDomainFor('javascript:alert(1)', 'allowlist', [], [])).toBeNull();
  });
});

describe('loosensRestrictions (hard mode)', () => {
  const prev = mergeSettings(DEFAULT_SETTINGS, {
    blocking: { blocklist: ['a.com', 'b.com'], allowlist: ['w.org'] },
    breaks: { blockDuringBreak: true },
  });

  it('allows adding to the blocklist', () => {
    const next = mergeSettings(prev, { blocking: { blocklist: ['a.com', 'b.com', 'c.com'] } });
    expect(loosensRestrictions(prev, next, 'blocklist')).toBeNull();
  });

  it('refuses removing from the blocklist', () => {
    const next = mergeSettings(prev, { blocking: { blocklist: ['a.com'] } });
    expect(loosensRestrictions(prev, next, 'blocklist')).toMatch(/b\.com/);
  });

  it('refuses adding to the allowlist in allowlist mode, allows removing', () => {
    const more = mergeSettings(prev, { blocking: { allowlist: ['w.org', 'x.org'] } });
    expect(loosensRestrictions(prev, more, 'allowlist')).toMatch(/x\.org/);
    const fewer = mergeSettings(prev, { blocking: { allowlist: [] } });
    expect(loosensRestrictions(prev, fewer, 'allowlist')).toBeNull();
  });

  it('refuses turning off break blocking', () => {
    const next = mergeSettings(prev, { breaks: { blockDuringBreak: false } });
    expect(loosensRestrictions(prev, next, 'blocklist')).not.toBeNull();
  });

  it('allows unrelated changes', () => {
    const next = mergeSettings(prev, { timer: { focusMin: 40 }, theme: { preset: 'forest' } });
    expect(loosensRestrictions(prev, next, 'blocklist')).toBeNull();
  });
});
