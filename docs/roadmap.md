# Roadmap

Features under consideration, in no particular order. Once a feature is planned, its plan lives in `feature-plans/<feature-id>/`.

## Recompute only what you changed

Simulate the world without you only inside the region your effects reach, instead of all of it.

## Multi-threaded tick

Split the population across workers using `SharedArrayBuffer`.

## Larger worlds

Simulate distant regions as statistical groups and generate individuals when your effects reach them, keyed by seed so the same person appears every time. This is the path to billions of people.

## Granular actions

Replace the five coarse actions with about 25 fine-grained ones aimed at a person, a neighbourhood or a business, done once or kept up as ongoing commitments, limited by money and weekly hours. This is the action catalog a free-text AI layer would target. Plan: `feature-plans/granular-actions/`.

## AI minds

Give the people closest to you language-model personalities for conversations and big life decisions. Players would use their own API key or a local model, so nobody hosting the game pays for everyone's AI usage. The same step can turn your written description into traits, and add a free-text layer that turns what you write into actions. That layer targets the action catalog (`ACTIONS` in `src/sim/actions.ts`), which already describes each action's parameters, costs and availability.


## Richer lives

Households, births and deaths, moving house, relationships that change over time, and ideas that change behavior.
