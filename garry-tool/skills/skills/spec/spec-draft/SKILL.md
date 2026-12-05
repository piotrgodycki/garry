---
name: spec-draft
description: Turns the conversation with the human about an idea into a feature file features/FEAT-x.md in the registry, with a title, a goal in plain words and the open questions. Use it at the start of the Spec stage, once the human wants the idea to become a feature.
stage: spec
---

# spec-draft

## Purpose

An idea becomes a feature only after a conversation with the human. This skill
writes down what that conversation settled: what the feature is, why it is wanted
and what is still open. It does not decide which services or contracts change;
`spec-decompose` does that from the file this skill writes.

## When to use

- Spec stage, first step, after the human has talked the idea through with Garry
  (an idea on the dashboard, Garry's field, or the phone).
- Again when the human changes the goal of a feature that is still at the spec stage.

## Input

- The conversation: the human's messages about the idea and Garry's answers.
- The registry, only to find the next free feature id and the existing features
  (to spot a duplicate).

## Steps

1. Read the whole conversation. Write the goal in one short paragraph, in the
   human's words: what the user of the product can do afterwards, and why.
2. Write the title: a few words, under 120 characters, naming the outcome, not the
   implementation ("Add to cart from search results", not "New event in search-mfe").
3. Look through `features/` for a feature with the same goal. If there is one, ask
   the human whether this is a change to that feature instead of writing a new one.
4. List what the conversation left open (scope limits, edge cases, wording) under
   Open questions. Do not answer them yourself.
5. Create the file with the next free `FEAT-<n>` id, status `spec`, and empty
   `services` and `contractChanges`. Use `garry feature new "<title>" --goal "<goal>"`
   or `POST /api/features`, which write the file in the shared format.
6. Hand the feature id to `spec-decompose` and `acceptance-criteria`.

## Output

`features/FEAT-x.md` in the registry, named `FEAT-<n>-<slug>.md`:

```markdown
---
id: FEAT-124
title: Add to cart from search results
status: spec
services: []
contractChanges: []
---

## Goal

Shoppers add a product to the cart straight from the search results and see the
cart update in the header, without opening the product page.

## Open questions

- Should the quantity be selectable in the results, or always 1?

## Stage state

- [ ] spec
- [ ] plan
- [ ] design
- [ ] implement
- [ ] review
- [ ] test
- [ ] integrate
```

## Notes

The file is the shared source for every later stage, so keep it free of guesses.
Anything the human did not say goes under Open questions, and the stage waits for
an answer when a question changes what gets built.
The reference implementation is `createFeature` in `garry-tool/src/registry/features.ts`.
