---
title: Bits
id: 2bb39dvcps4zl
order: 0
tags:
  - bits
  - binary
  - basics
summary: >-
  The smallest piece of information: one choice between two states, and why
  computers build everything out of them.
---
# Bits

A computer is a machine that stores and changes information. Everything it holds, whether this page, a photo, a song or the program that shows them, is built from one tiny building block repeated billions of times: the **bit**.

## A bit is a choice between two things

A **bit** (short for *binary digit*) is the smallest possible piece of information: the answer to a single yes-or-no question. We write the two possible answers as **0** and **1**.

The 0 and 1 are only names. A bit could just as well be called off and on, no and yes, or down and up. What makes something a bit is that it has exactly two states, and the two can never be mistaken for each other.

![Anything with two clearly different states can store a bit: a switch, a lamp, a voltage on a wire](_assets/two-states.svg)

Inside a computer, a bit is usually a voltage on a tiny wire: close to 0 volts means 0, and around one volt means 1. The parts that hold and switch those voltages are **transistors**, microscopic switches that are themselves turned on and off by electricity. A modern processor contains billions of them, each one switching billions of times a second.

## Why only two states?

Why not use ten voltage levels, so that one wire could hold a whole decimal digit? Because electricity is messy. Voltages wobble because of heat, interference and neighbouring wires switching. With ten levels squeezed close together, a small wobble could turn a 6 into a 7.

With only two levels far apart, the computer asks one simple question: is the voltage above a **threshold** or below it? A wobble is almost never big enough to cross that line, so the bit is read correctly every time.

![A noisy voltage read as bits: anything above the threshold counts as 1, anything below as 0](_assets/noisy-signal.svg)

This is the main reason computers are binary. Two states are the easiest to tell apart quickly, cheaply and reliably, and reliability matters when a processor reads billions of bits every second.

## More bits, more patterns

One bit can say only one of two things. To say more, put bits side by side. Two bits have four possible patterns (00, 01, 10, 11), and three bits have eight. Each extra bit doubles the count, because every existing pattern can now end in either a 0 or a 1.

![Every extra bit doubles the number of patterns: 1 bit gives 2, 2 bits give 4, 3 bits give 8](_assets/bit-patterns.svg)

The doubling grows fast. Eight bits give 256 patterns, enough for every letter, digit and punctuation mark in English. 32 bits give over four billion. 64 bits give about 18 quintillion, which is 18 followed by 18 zeros.

A pattern of bits means nothing on its own until we agree on what it stands for. The numbers in the figure (`= 0`, `= 1`, `= 2` …) are one such agreement: read the bits as a number written in base 2. That agreement, binary numbers, is so useful that it gets the next page.

## Key ideas

- A **bit** is one choice between two states, written 0 or 1.
- In hardware, a bit is usually a low or a high voltage, held and switched by transistors.
- Computers use two states because two states survive electrical noise.
- *n* bits can form 2ⁿ different patterns. What a pattern *means* is a matter of agreement.

**Next:** [[id:34utgxl0iz24y|Bytes →]]
