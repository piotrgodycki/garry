---
name: work-breakdown
description: Breaks a feature into one task list per service repository, in the delegation order of the dependency graph, each task small, tied to acceptance criteria and to the contract it relies on. Use it at the end of the Plan stage, after dependency-graph.
stage: plan
---

# work-breakdown

## Purpose

Each service repository gets its own agent in Implement, and that agent sees only
its own repository and its slice of the contracts. This skill gives each one a
task list it can finish without asking: what to build, which acceptance criteria
it delivers, and what it may assume from the services before it.

## When to use

- Plan stage, last step, after `dependency-graph`.
- Again when the graph, the acceptance criteria or the contract changes.

## Input

- dependency-graph: the delegation order and the edges from `features/FEAT-x.md`.
- The acceptance criteria and the services section of the same file.
- The impact report, for the contract entries each service produces or consumes.

## Steps

1. Walk the services in the delegation order.
2. For each service, write its tasks: one change each, small enough for one
   commit (a component, an event handler, a migration, a test).
3. Tie every task to the acceptance criteria it delivers (AC1, AC2, ...). Every
   criterion of this service needs at least one task; a task with no criterion is
   scope nobody asked for.
4. Name the contract each task relies on (`events.json: cart:item-added`). The
   agent reads it from `.garry/contracts` after `sync-contracts`; it never waits on
   another service's code.
5. Add the tests each task needs, matching how the criterion is checked (unit, e2e,
   screenshot).
6. Write the lists into the feature file under `## Tasks`, one subsection per
   service in the delegation order, and tick plan in Stage state.

## Output

tasks-per-repo: a `## Tasks` section in `features/FEAT-x.md`, the brief each
Implement agent receives.

```markdown
## Tasks

### search-mfe

- [ ] Add an Add to cart button to ProductCard (AC1).
- [ ] Emit cart:item-added with productId and qty 1 on press (AC1, events.json).
- [ ] e2e: pressing the button emits the event once (AC1).

### checkout-mfe

- [ ] Handle cart:item-added in the cart store; repeat adds raise qty (AC3).
- [ ] Unit test for a repeat add (AC3).

### shell

- [ ] Show the cart count in the header from cart:item-added (AC2).
- [ ] e2e: the count shows 1 within 1 second of the first add (AC2).
```

## Notes

A task must make sense to an agent that sees only its own repository. Write the
names of files, components and contract entries as they are in that repository and
in the registry, and leave out instructions for other services.
