---
description: Index of project documentation files with one-line descriptions
globs:
  - docs/**
---

# Documentation Index

- `docs/ops/system.md` -- Ops system: the three loops (scraper health, data quality, coverage), automations, prod-write gates, measures, replaying a pipeline change (diff report every `src/pipeline/**` PR pastes) + golden corpus, migration template + dry run + failed-migration runbook
- `docs/source-onboarding-playbook.md` -- Step-by-step guide for adding new data sources
- `docs/roadmap.md` -- Implementation roadmap for source scaling, historical import, monitoring
- `docs/competitive-analysis.md` -- Harrier Central competitor analysis and strategic positioning
- `docs/kennel-page-redesign-spec.md` -- Kennel profile enrichment and page redesign spec
- `docs/kennel-research/` -- Regional kennel research (DC, Chicago, SF Bay, London -- 40+ kennels)
- `docs/misman-attendance-requirements.md` -- Kennel attendance management (misman tool) requirements
- `docs/misman-implementation-plan.md` -- Sprint plan for misman feature (8a-8f)
- `docs/config-driven-onboarding-plan.md` -- Config-driven source onboarding design (6-phase admin wizard)
- `docs/test-coverage-analysis.md` -- Test coverage gap analysis and priorities
- `docs/self-healing-automation-plan.md` -- Original 2026 self-healing design (superseded)
- `docs/self-healing-v2-plan.md` -- Self-healing v2: review of the old loop and the scraper-doctor redesign
- `docs/residential-proxy-spec.md` -- Architecture and deployment guide for residential proxy
- `docs/kennel-directory-mapping-review.md` -- Review of Hash Rego / Half-Mind / resolver kennel mapping (R1-R8) with a shipped-status section; Hash Rego discovery links are identity only, the seed kennelSlugMap is the scraped list
- `docs/kennel-external-ids-plan.md` -- R5 plan: confirmed KennelDiscovery row as the one identity record (+ scraped flag), built when triggered; optional Hash Rego special-events step with its risks; GATR seed-to-prod gap
- `docs/growth/outreach-kit.md` -- Organiser outreach (WS-G, Dec 2026): badge, UTM-tagged kennel links, `scripts/outreach-kit.ts`, per-kennel counting query
- `docs/hashnyc-ical-cutover.md` -- SHIPPED cutover: HashNYC HTML scraper -> iCal feed (relaunch label changes, NAWW-vs-NASS routing rule, 2026-11-14 Friendsgiving re-homed to nawwh3)
- `infra/proxy-relay/` -- NAS-deployed residential proxy (Cloudflare Tunnel + Node.js forwarder)
- `infra/browser-render/` -- NAS-hosted Playwright rendering service (Dockerfile + server.js)
