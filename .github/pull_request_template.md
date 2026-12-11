## What changed

<!-- Why this change exists. Two or three sentences. -->

## Definition of Done

- [ ] Implementation: the endpoint and the screen that calls it ship together
- [ ] Tests — unit, integration, a cross-tenant negative for every scoped route,
      positive **and** negative permission tests per role
- [ ] `openapi.json` regenerated (`pnpm openapi`) when an endpoint changed
- [ ] README updated where setup, configuration or deployment changed
- [ ] Coverage ratchet holds (global 80% / domain 95% / tenancy + permissions 100% branch)
