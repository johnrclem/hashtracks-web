# Retro — Lagos H3 (lagos-h3, Lagos, Nigeria) — handoff 2026-11-11

**Not onboarded:** the source is down. Every public page on `lagosh3.com`, including the WordPress REST
feed the adapter would read, returns HTTP 500. The handoff was 31 days old, so it needed a live re-check
before building, and that check failed. Checked live 2026-12-12.

**This may be temporary.** The kennel was active when the handoff was written (run #2597 on 2026-11-02), and
nothing suggests it has folded. The site was only watched for part of one morning.

## Evidence (2026-12-12, 10:10 to 10:19 UTC, repeated checks)

| URL | Result |
|---|---|
| `https://lagosh3.com/wp-json/wp/v2/posts?per_page=100` (the feed) | 500 every time |
| `https://lagosh3.com/wp-json/wp/v2/posts?per_page=5` | 500 |
| `https://lagosh3.com/`, `/feed/`, `/wp-json/`, `/lagos-kennels/`, `/wp-sitemap.xml` | 500 |
| `https://lagosh3.com/wp-content/uploads/2024/08/logo-hash.fw_.png` | 200 |
| `https://lagosh3.com/wp-login.php` | 200 |

- The error page is WordPress's own: "There has been a critical error on this website." It's the same for a
  plain request and a browser user agent, so it isn't a bot block.
- The login page and static files load, so the domain, hosting and WordPress core work. That points to a
  crash in a theme or plugin, which the site's admin has to fix.
- When it broke is unknown. The handoff read 69 posts from the feed on 2026-11-11.

## What would unblock it
1. **The feed returns 200 again** at `https://lagosh3.com/wp-json/wp/v2/posts?per_page=100`. Delete this retro
   and the handoff goes back in the build backlog. The rest of it (seed, region edits, adapter plan) was
   not found to be wrong, but nothing in it could be re-checked against the live site.
2. Then confirm there are runs newer than #2597 before building, since posts can't be seen today.

No adapter, seed or region code was written.
