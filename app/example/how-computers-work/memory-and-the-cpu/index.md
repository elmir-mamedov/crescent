---
title: Memory and the CPU
id: 0ybq02dr8ajo6
order: 2
tags:
  - memory
  - cpu
  - ram
  - instruction-cycle
  - basics
summary: >-
  Memory is a long row of numbered bytes; the CPU fetches instructions from it
  and carries them out one after another, in an endless loop.
---
# Memory and the CPU

You now know what [[id:2bb39dvcps4zl|bits]] and [[id:34utgxl0iz24y|bytes]] are. But where do the bytes live, and what does anything with them? That is the job of two parts of the computer: **memory**, which remembers bytes, and the **CPU**, which does things with them.

## Memory: a long row of numbered boxes

Picture memory, also called **RAM** (random-access memory), as an enormously long row of boxes. Each box holds exactly one byte, and each box has a number called its **address**, counting up from 0. A laptop with 16 GB of RAM has about 16 billion of these boxes.

![Memory is a long row of numbered boxes; each box holds one byte, and its number is its address](_assets/memory-boxes.svg)

Memory can do only two things:

- **Read:** "what is in box `0x2001`?" The answer is `0x69`.
- **Write:** "put `0x2a` into box `0x2004`."

Addresses are usually written in hex, which is why you'll see numbers like `0x2001`. An address is just a number, so it can itself be stored in memory like any other number.

Memory has no idea what its bytes mean. The first three boxes in the figure hold `48 69 21`, which read as ASCII text spell "Hi!". The same row of boxes holds numbers, text, pictures and, as you'll see in a moment, programs.

RAM forgets everything when the power goes off. That is why your computer also has a disk or SSD for files you want to keep. A program is copied from the disk into RAM before it runs. RAM and disks are only two of the kinds of memory a computer combines; [[id:003y6eroowldh|Kinds of Memory]] compares them all.

## The CPU: the part that does things

The **CPU** (central processing unit, or simply the processor) is the part that actually computes. It has three main parts:

![The CPU (control unit, ALU, registers) talks to memory over a bus: it sends an address and data travels back or forth](_assets/cpu-and-memory.svg)

- The **control unit** reads instructions and directs everything else.
- The **ALU** (arithmetic logic unit) is the calculator. It adds, subtracts, compares numbers and combines bits.
- The **registers** are a small set of storage slots inside the CPU itself, where it keeps the few values it is working on right now. They are important enough to get their own page.

The CPU and memory are connected by wires called the **bus**. To read, the CPU puts an address on the bus and memory answers with the byte or bytes stored there. To write, the CPU sends an address together with the data to store.

## A program is just bytes in memory

Here is the idea that makes a computer programmable: **instructions are stored in memory as bytes, right next to the data**.

A program is a list of instructions. Each instruction is a few bytes that the CPU knows how to interpret, meaning something like "add these two registers" or "copy this register into memory". The complete set of instructions a CPU understands is called its **instruction set**. Intel and AMD processors use an instruction set called **x86-64**. Apple's M-series chips and almost all phones use a different one, **ARM64**.

In the figure above, the five bytes `b8 02 00 00 00` starting at address `0x1000` are one instruction. It means "put the number 2 into the register called `eax`". The bytes starting at `0x1005` are the next instruction.

How does the CPU know where it is in the program? It keeps the address of the next instruction in a special register called the **instruction pointer**. On x86-64 it is named `rip`. In the figure, `rip` holds `0x1005`: the first instruction has already run, and the CPU is about to read the second.

## The instruction cycle

Everything a CPU does comes down to one simple loop, repeated for as long as the power is on:

![The instruction cycle: fetch the next instruction, decode it, execute it, then repeat](_assets/fetch-decode-execute.svg)

1. **Fetch:** read the bytes of the next instruction from memory, at the address in the instruction pointer.
2. **Decode:** work out what those bytes mean: which operation, which registers, which numbers.
3. **Execute:** do it. Then move the instruction pointer to the next instruction, and start again.

Some instructions, called **jumps**, set the instruction pointer to a different address instead of letting it move on to the next instruction. That is how a program repeats things (loops) and makes decisions ("if the result was zero, go there instead").

The CPU's **clock** keeps the loop moving. A 3 GHz processor's clock ticks three billion times per second. Modern CPUs are far cleverer than this simple picture: they work on many instructions at once, overlapping their steps like an assembly line, and can finish several instructions per tick. But the result is always the same as if each instruction had run alone, one after another, exactly as the loop describes.

You can watch this loop run step by step, with real x86-64 instructions, on the next page.

## Key ideas

- **Memory** is a long row of bytes, each with a numbered **address**. It can only read and write.
- The **CPU** contains a control unit, an ALU and registers, and talks to memory over the **bus**.
- **Programs are bytes in memory**, stored the same way as data.
- The CPU runs one endless loop: **fetch, decode, execute**. The instruction pointer (`rip`) says where it is.

**Next:** [[id:0e175vtyyvv49|Registers →]]
