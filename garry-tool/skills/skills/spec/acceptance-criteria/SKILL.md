---
name: acceptance-criteria
description: Writes measurable acceptance criteria for a feature, each one testable and tied to the service that delivers it, into the feature file. Use it in the Spec stage after spec-draft; Review and Test check the code against them.
stage: spec
---

# acceptance-criteria

## Purpose

The acceptance criteria are how everyone after the Spec stage knows the feature is
done. `review-spec-match` checks every pull request against them, and the Test
stage turns them into tests. A criterion nobody can check is not a criterion.

## When to use

- Spec stage, after `spec-draft`, once the goal is settled.
- Again when the human changes the goal or answers an open question that changes
  the behaviour.

## Input

- `features/FEAT-x.md`: the goal, the open questions and, when `spec-decompose` has
  run, the services list.

## Steps

1. Read the goal and list the behaviours the human asked for, including the empty,
   error and loading states they imply.
2. Write each behaviour as one criterion in the form: given a starting state, when
   an action, then an observable result. Use numbers instead of words like fast or
   many ("within 1 second", "up to 99 items").
3. Name the service that delivers each criterion. A criterion that spans services
   is split into one per service, so each pull request can be checked on its own.
4. Mark how each one is checked: unit, e2e, or screenshot.
5. Leave out anything the human did not ask for. If a criterion needs a decision
   (a limit, a wording), add it to Open questions instead of choosing.
6. Write the list into the feature file under `## Acceptance criteria`, numbered so
   reviews can cite them (AC1, AC2, ...).

## Output

acceptance-criteria: a numbered section in `features/FEAT-x.md`.

```markdown
## Acceptance criteria

- AC1 (search-mfe, e2e): given search results, when the shopper presses Add to cart
  on a product, then a cart:item-added event is emitted with its productId and qty 1.
- AC2 (shell, e2e): given an empty cart, when cart:item-added arrives, then the
  header cart count shows 1 within 1 second.
- AC3 (checkout-mfe, unit): given an item already in the cart, when it is added
  again, then its quantity goes up by one and no second line appears.
```

## Notes

Every criterion must be checkable from outside the code: a test, a screenshot or a
value a reviewer can read. When the goal is too vague to write one, the spec is not
ready; ask the human.
