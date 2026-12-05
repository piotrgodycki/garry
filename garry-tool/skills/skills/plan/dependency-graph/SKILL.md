---
name: dependency-graph
description: Builds the dependency graph between the services of a feature from the catalog and the contracts and derives the delegation order, producers before consumers, contract first. Use it in the Plan stage after impact-analysis.
stage: plan
---

# dependency-graph

## Purpose

Implement, Review and Test run once per service, and the order matters: a service
that consumes something from another service is built after it. This skill turns
the affected services and the contracts into that order and writes it down, so
every later stage and the human see the same plan.

## When to use

- Plan stage, after `impact-analysis`.
- Again when the services of a feature or the contracts between them change.

## Input

- affected-services: the `services` of `features/FEAT-x.md`.
- The catalog: `consumes` of each affected service, for module and API edges.
- The contracts: `producers` and `consumers` of the changed events in
  `contracts/events.json`, and the operations in `contracts/api.json`.

## Steps

1. Make one node per affected service, plus one node for the contract change
   itself, which comes first.
2. Add an edge from producer to consumer for every `consumes` entry between two
   affected services, every changed event, and every API operation one affected
   service calls on another. Drop edges to services outside the feature.
3. Order the nodes so every producer comes before its consumers. Services with no
   edge between them may run in parallel; say so.
4. When there is a cycle, report it with the services on it. Break it only by the
   rule the code uses (the order of the feature's `services` list) and flag it for
   the human, because a cycle usually means a contract belongs elsewhere.
5. Write the graph and the delegation order into the feature file under
   `## Dependency graph`, and hand it to `work-breakdown`.

## Output

dependency-graph: a section in `features/FEAT-x.md`, also used by
`cross-repo-merge` to merge the pull requests in the same order.

````markdown
## Dependency graph

```
events.json (cart:item-added)
   -> search-mfe    (produces the event)
   -> checkout-mfe  (consumes it, renders CartSummary)
   -> shell         (cart preview in the header)
```

Delegation order: search-mfe -> checkout-mfe -> shell.
````

## Reference implementation

`loadServices` and `delegationOrder` in `garry-tool/src/orchestrate/graph.ts`
compute the order from the catalog; `garry feature FEAT-x` prints it. The skill
must agree with that order, and add the event and API edges and the reasons for
each edge that the code does not show.
