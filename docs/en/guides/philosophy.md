---
layout: doc
outline: 'deep'
label: 'On this page'
title: 'Philosophy of Reactive Engine'
description: 'Why business logic should remain sovereign, how the Zero-Allocation signal graph works, and why we built our own Zero-VDOM renderer.'
head:
  - - meta
    - name: keywords
      content: reactive, signals, javascript, zero-vdom, architecture
prev: false
next:
  text: 'Quick Start'
  link: '/en/guides/quick-start'
---

# Philosophy of Reactive Engine

In modern frontend development, UI frameworks have taken on too many responsibilities. They dictate not only how buttons are rendered, but also where data lives, how network requests are cancelled, and when business logic gets re-evaluated.

`@pravosleva/reactive-engine` is built around a single conviction: **application logic should be sovereign**. It should not have to bend around React rendering cycles, dependency arrays, or template compiler quirks.

::: tip The Core Metaphor
In a traditional VDOM workflow, updating a single number in the corner of the screen resembles a renovation where a crew tears down a partition wall, rebuilds it from blueprints, diffs it against an old photograph, and only then repapers a single square meter.

In **Reactive Engine**, a component acts like a **draftsman**: it assembles the DOM structure once and stretches fine reactive threads directly from data sources to specific text nodes, attributes, and CSS properties in the browser. When data changes, a signal simply pulls the right thread — and only that exact DOM node updates.
:::

## Four Design Principles

### 1. The UI Is Just a Thin, Swappable Shell (Framework Agnostic)
Your authentication flow, shopping cart, state machine, or WebSocket client should run and be tested in a plain terminal via Vitest/Jest in milliseconds without browser emulation.
* **Proven in practice:** in our open benchmark [ADS-B Live Radar](https://github.com/pravosleva/compare-radars), the exact same service handling a map, periodic polling, and live filtering of 1,500 aircraft runs without a single line of business-logic changes across **React 19**, **Vue 3.5**, **Angular 20+**, **Preact**, and our own Zero-VDOM renderer **`@pravosleva/reactive-engine/dom`**.
* **What this gives your team:** if your company decides two years from now to switch UI stacks or move part of the domain logic into Node.js or a Web Worker, you only rewrite the view layer.

### 2. Principle of Least Knowledge
A UI element should know only as much about state as it needs to render on screen.
* If a badge only displays `User: John`, it should never re-render when the user object's `permissions` array or session token updates.
* Atomic signals guarantee that graph updates happen as surgical mutations, bypassing component re-execution and Virtual DOM tree diffing.

### 3. Explicitness and Predictability Over Hidden Magic
In Reactive Engine, data flow is transparent at every step:
* You explicitly declare a source of truth (`signal`) or a granular form (`reactive`).
* You explicitly define a lazy derived value (`computed`) that caches its result and only recalculates when upstream dependencies actually change.
* You are protected from intermediate inconsistent states ("glitches"): automatic microtask batching coalesces a burst of synchronous mutations into a single atomic transaction.

### 4. Mechanical Sympathy for V8 (Zero-Allocation Hot Path)
Starting with the **v3.x** series, predictability applies not only to the API, but also to memory layout:
* The dependency graph is built on **intrusive doubly linked lists** (`NodeLink`) and **object pooling** (`LinkPool`) — the hot propagation path allocates zero intermediate arrays, `Set` collections, or closures (`0 B` allocated per tick).
* Paired with the experimental `@pravosleva/reactive-engine/dom` renderer (`~2.2 kB` Gzip), eliminating Virtual DOM trees and Fiber structures saves up to **39% of browser JS heap memory** compared to React 19 while delivering a faster cold boot.

## Who Is This Engine For?

* **Builders of demanding, data-heavy interfaces:** interactive maps, order books, real-time telemetry dashboards, and audio/video editors where unnecessary re-renders directly hurt FPS and battery life.
* **Long-lived products and microfrontends:** where the domain model lives for years while different UI frameworks or buildless UMD widgets coexist around it.
* **Engineers tired of the "memoization tax":** those who want to write clean, linear TypeScript without sprinkling `React.memo`, `useMemo`, and `useCallback` everywhere just to keep the UI responsive.
