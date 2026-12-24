---
name: impact-analysis
description: Analyses what each planned contract change does to the services that consume it, classifies it as additive or breaking, and writes an impact report. Use it at the start of the Plan stage, after spec-decompose and before any contract is changed.
stage: plan
---

# impact-analysis

## Purpose

Contract first means the contract changes before the code, so the plan must know
who a contract change will hurt before Design makes it. This skill finds every
consumer of every changed contract entry, including services outside the feature,
and says whether they keep working.

## When to use

- Plan stage, first step, after `spec-decompose` has written the affected
  contracts.
- Again whenever the list of affected contracts changes.

## Input

- affected-contracts: the `contractChanges` of `features/FEAT-x.md` and the entries
  inside each file that change.
- The catalog: every `catalog/<service>.yaml`, for `consumes`, `exposes` and `api`.
- The contracts: the current `contracts/*.json`, to compare the change against.

## Steps

1. For each changed entry (an event, a remote module, a shared dependency, a design
   token, an API operation), list every service that consumes it, from the
   `consumers` of the event, the `consumes` of each manifest, and `api.json`.
2. Classify the change:
   - additive: a new entry, or a new optional field; existing consumers keep
     working.
   - breaking: a removed or renamed entry, a removed or retyped field, a new
     required field, a major version of a shared dependency.
3. For each breaking change, list the consumers that must change with it. A
   consumer outside the feature's services is a finding: either it joins the
   feature or the change is made additive (a new event name, a new optional
   field, a deprecation period).
4. Say whether the registry version needs a bump (any change) and of which kind
   (major for breaking, minor for additive).
5. List the risks a human must decide on, if any.

## Output

impact-report, handed to `dependency-graph`, `contract-update` and `api-contract`:

```markdown
## Impact

| Contract | Entry | Change | Consumers | Must change |
| --- | --- | --- | --- | --- |
| events.json | cart:item-added | additive (new producer search-mfe) | checkout-mfe, shell | none |

Version: minor bump of the registry.
Services outside the feature that are affected: none.
Decisions for the human: none.
```

## Notes

The report is read by people too, so name services and entries exactly as in the
registry. When a breaking change reaches a service the feature does not list, stop
the pipeline at Plan and ask the human; never widen the feature on your own.
