---
name: spec-decompose
description: Works out which services a feature touches and which contract files it changes, from the feature file and the service catalog, and records both in the feature's frontmatter. Use it in the Spec stage after spec-draft.
stage: spec
---

# spec-decompose

## Purpose

A feature is written in product words. Everything after the Spec stage needs it in
system words: which service repositories change, and which shared contracts
between them. This skill maps one to the other, using only what the registry says
each service owns.

## When to use

- Spec stage, after `spec-draft` has written `features/FEAT-x.md`.
- Again when the goal of the feature changes, or a service is added to the catalog
  that may own part of it.

## Input

- `features/FEAT-x.md`: the goal and the open questions.
- The catalog: `catalog/<service>.yaml` for every service, with its `owner`,
  `stack`, `kind`, `exposes`, `consumes`, `api` and `db`.
- The contracts in `contracts/`, to see which events, remotes, tokens and API
  operations exist today.

## Steps

1. Split the goal into the user visible pieces (a view, a button, a stored record,
   a notification).
2. For each piece, find the service that owns it from what it `exposes` and from its
   API operations. Never assign a piece to a service by its name alone.
3. Follow the edges: when a piece needs data or an event from another service,
   that service is affected too if its side must change.
4. List the contract files that change, from `events.json`, `remotes.json`,
   `shared-deps.json`, `design-tokens.json` and `api.json`. A new or changed event
   payload, exposed module, shared dependency, token or operation is a change.
5. When no service owns a piece, say so: it is a new service (`garry scaffold`)
   or a question for the human, not something to squeeze into a near match.
6. Write the result into the feature frontmatter (`services`, `contractChanges`)
   and add one line per service to the body saying what it does for this feature.
7. Hand the lists to `impact-analysis`.

## Output

- affected-services: the `services` list in the frontmatter, every name present
  in the catalog.
- affected-contracts: the `contractChanges` list, plus the entries inside each
  file that change (for example `events.json: cart:item-added, new`).

```markdown
## Services

- search-mfe: adds the Add to cart button on ProductCard and emits cart:item-added.
- checkout-mfe: listens for cart:item-added and updates CartSummary.
- shell: shows the cart count in the header.
```

## Notes

Prefer fewer services. A service belongs on the list only if its code changes; a
service that keeps working unchanged against a new contract is a consumer that
`impact-analysis` checks, not an affected service.
