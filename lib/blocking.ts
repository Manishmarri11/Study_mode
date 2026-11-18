/**
 * Blocking via declarativeNetRequest SESSION rules scoped with `tabIds`, so rules only
 * ever touch tabs in the session window (tabIds is only supported for session rules).
 *
 * The first half of this file is pure (rule building, matching, host-access parsing,
 * hard-mode checks) and unit tested. The browser-facing half is at the bottom.
 *
 * Host access:
 * - Domains the user granted host access to get a `redirect` to blocked.html.
 * - Domains without host access get a `block` rule (implicitly allowed by the
 *   declarativeNetRequest permission). The user sees Chrome's "blocked" page instead of
 *   ours, but blocking still works with zero setup.
 */
import { browser, type Browser } from 'wxt/browser';
import { normalizeDomain, type RuleMode, type Settings } from './schema';

// ---------- types ----------

/** Structural subset of chrome.declarativeNetRequest.Rule using string literals. */
export type DnrRule = {
  id: number;
  priority: number;
  action:
    | { type: 'block' }
    | { type: 'allow' }
    | { type: 'redirect'; redirect: { regexSubstitution: string } };
  condition: {
    tabIds: number[];
    resourceTypes: ['main_frame'];
    requestDomains?: string[];
    regexFilter?: string;
  };
};

export type HostAccess = { all: boolean; domains: string[] };

export type RuleInput = {
  tabIds: number[];
  ruleMode: RuleMode;
  blocklist: string[];
  allowlist: string[];
  /** Domains currently unlocked via "continue anyway". */
  unlocked: string[];
  access: HostAccess;
  /** chrome-extension://<id>/blocked.html */
  blockedPageUrl: string;
};

export const PRIORITY = { catchAll: 1, block: 2, allow: 3 } as const;

/** Only http(s) top-level navigations are ever affected. */
const HTTP_REGEX = '^(https?://.+)$';

// ---------- pure helpers ----------

/** True if `host` is `domain` or a subdomain of it. */
export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

/** Origin pattern used for optional host permission requests for a domain. */
export function originPattern(domain: string): string {
  return `*://*.${domain}/*`;
}

const ALL_URL_PATTERNS = new Set(['<all_urls>', '*://*/*']);

/** Parses chrome.permissions.getAll().origins into a HostAccess. */
export function accessFromOrigins(origins: string[]): HostAccess {
  const all =
    origins.some((o) => ALL_URL_PATTERNS.has(o)) ||
    (origins.includes('http://*/*') && origins.includes('https://*/*'));
  const domains = new Set<string>();
  for (const o of origins) {
    const m = /^(?:\*|https?):\/\/(?:\*\.)?([^/*]+)\/\*$/.exec(o);
    const d = m?.[1] ? normalizeDomain(m[1]) : null;
    if (d) domains.add(d);
  }
  return { all, domains: [...domains] };
}

export function hasAccess(access: HostAccess, domain: string): boolean {
  return access.all || access.domains.some((d) => hostMatches(domain, d));
}

/** Domains in `wanted` that still need a host permission grant. */
export function missingAccess(access: HostAccess, wanted: string[]): string[] {
  return access.all ? [] : wanted.filter((d) => !hasAccess(access, d));
}

/**
 * Which domain a navigation to `url` is blocked under, or null if it isn't blocked.
 * In blocklist mode it's the matching blocklist entry (so "m.reddit.com" maps to
 * "reddit.com"); in allowlist mode it's the URL's host without "www.".
 */
export function blockedDomainFor(
  url: string,
  mode: RuleMode,
  blocklist: string[],
  allowlist: string[],
  unlocked: string[] = [],
): string | null {
  const host = hostOf(url);
  if (!host) return null;
  if (unlocked.some((d) => hostMatches(host, d))) return null;
  if (mode === 'blocklist') {
    // Prefer the most specific entry.
    const hits = blocklist.filter((d) => hostMatches(host, d)).sort((a, b) => b.length - a.length);
    return hits[0] ?? null;
  }
  if (allowlist.some((d) => hostMatches(host, d))) return null;
  return normalizeDomain(host);
}

/** Builds the full set of session rules. Returns [] when there is nothing to scope to. */
export function buildSessionRules(i: RuleInput): DnrRule[] {
  if (i.tabIds.length === 0) return []; // an empty tabIds list is invalid in DNR
  const tabIds = [...new Set(i.tabIds)].sort((a, b) => a - b);
  const base = { tabIds, resourceTypes: ['main_frame'] as ['main_frame'] };
  const redirect = {
    type: 'redirect' as const,
    // url= goes last and unencoded; blocked.html reads everything after "url=".
    redirect: { regexSubstitution: `${i.blockedPageUrl}?url=\\1` },
  };
  const rules: DnrRule[] = [];

  if (i.ruleMode === 'blocklist') {
    const domains = i.blocklist.filter((d) => !i.unlocked.some((u) => hostMatches(d, u)));
    const withAccess = domains.filter((d) => hasAccess(i.access, d));
    const without = domains.filter((d) => !hasAccess(i.access, d));
    if (withAccess.length) {
      rules.push({
        id: rules.length + 1,
        priority: PRIORITY.block,
        action: redirect,
        condition: { ...base, requestDomains: withAccess, regexFilter: HTTP_REGEX },
      });
    }
    if (without.length) {
      rules.push({
        id: rules.length + 1,
        priority: PRIORITY.block,
        action: { type: 'block' },
        condition: { ...base, requestDomains: without },
      });
    }
    // Higher-priority allow for unlocks; this also covers unlocking a subdomain
    // (m.x.com) while its parent (x.com) stays blocked.
    if (i.unlocked.length) {
      rules.push({
        id: rules.length + 1,
        priority: PRIORITY.allow,
        action: { type: 'allow' },
        condition: { ...base, requestDomains: [...new Set(i.unlocked)] },
      });
    }
    return rules;
  }

  // Allowlist: low-priority catch-all, higher-priority allow for allowed + unlocked domains.
  rules.push({
    id: rules.length + 1,
    priority: PRIORITY.catchAll,
    action: i.access.all ? redirect : { type: 'block' },
    condition: { ...base, regexFilter: HTTP_REGEX },
  });
  const allowed = [...new Set([...i.allowlist, ...i.unlocked])];
  if (allowed.length) {
    rules.push({
      id: rules.length + 1,
      priority: PRIORITY.allow,
      action: { type: 'allow' },
      condition: { ...base, requestDomains: allowed },
    });
  }
  return rules;
}

/**
 * During a hard-mode session, a settings change may only ADD restrictions.
 * Returns a reason string if `next` loosens anything compared to `prev`, else null.
 */
export function loosensRestrictions(
  prev: Settings,
  next: Settings,
  ruleMode: RuleMode,
): string | null {
  if (ruleMode === 'blocklist') {
    const removed = prev.blocking.blocklist.filter((d) => !next.blocking.blocklist.includes(d));
    if (removed.length) return `Can't remove sites during a hard session: ${removed.join(', ')}`;
  } else {
    const added = next.blocking.allowlist.filter((d) => !prev.blocking.allowlist.includes(d));
    if (added.length) return `Can't allow new sites during a hard session: ${added.join(', ')}`;
  }
  if (prev.breaks.blockDuringBreak && !next.breaks.blockDuringBreak) {
    return "Can't turn off break blocking during a hard session";
  }
  return null;
}

// ---------- browser-facing ----------

export function blockedPageUrl(): string {
  return browser.runtime.getURL('/blocked.html');
}

export async function getHostAccess(): Promise<HostAccess> {
  const perms = await browser.permissions.getAll();
  return accessFromOrigins(perms.origins ?? []);
}

/** Replaces all session rules atomically with `rules`. */
export async function applySessionRules(rules: DnrRule[]): Promise<void> {
  const existing = await browser.declarativeNetRequest.getSessionRules();
  await browser.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existing.map((r) => r.id),
    // Our DnrRule uses string literals; Chrome's types declare the same values as enums.
    addRules: rules as unknown as Browser.declarativeNetRequest.Rule[],
  });
}

export async function clearSessionRules(): Promise<void> {
  await applySessionRules([]);
}
