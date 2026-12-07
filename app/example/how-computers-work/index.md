---
title: How Computers Work
id: 26rowq2t45r5k
summary: >-
  A ground-up guide to what happens inside a computer when it runs your code,
  from a single bit to a compiler, for someone meeting these ideas for the
  first time.
tags:
  - basics
  - computer-architecture
---
# How Computers Work

A ground-up guide to what happens inside a computer when it runs your code, from a single bit to a compiler, written for someone meeting these ideas for the first time.

Every program you have ever used is, at the bottom, a list of bytes that a CPU reads and carries out one by one. These pages follow one tiny program, a function that squares a number, down through every layer, from the code a person writes to the voltages on the wires:

![One program, five ways of writing it: source code, assembly, machine code, bits, voltage](_assets/layers-of-a-program.svg)

## Read in this order

Each page builds on the one before it.

1. **[[id:2bb39dvcps4zl|Bits]]**: the smallest piece of information, and why computers use only two states.
2. **[[id:34utgxl0iz24y|Bytes]]**: eight bits; binary numbers, hexadecimal, and why one byte can be a number, a letter or a colour. *Includes a byte you can flip bit by bit.*
3. **[[id:0ybq02dr8ajo6|Memory and the CPU]]**: numbered boxes of bytes, the parts of a processor, and the fetch–decode–execute loop.
4. **[[id:0e175vtyyvv49|Registers]]**: the CPU's tiny, very fast working slots. *Includes a simulator that steps through real x86-64 instructions.*
5. **[[id:1svdl3cvyf7ma|Machine Code and the Assembler]]**: decoding instructions bit by bit, and the tool that writes them for you.
6. **[[id:2nwovf6m8w892|Compilers]]**: how `return x * x;` becomes `imul edi, edi`.

**Side trip:** [[id:003y6eroowldh|Kinds of Memory]] covers registers, cache, RAM, SSDs, hard disks and firmware ROM, and why a computer needs all of them. It reads best after Registers.

Every byte of machine code shown in these pages is real output from real tools (GCC 13, Clang 18 and the LLVM assembler), not a made-up example.

## Where to go next

- **Compiler Explorer** ([godbolt.org](https://godbolt.org)): type code and watch the assembly appear as you type.
- **Easy 6502** ([skilldrick.github.io/easy6502](https://skilldrick.github.io/easy6502/)): write assembly for a classic 1970s CPU in your browser, step through it, and watch its registers and screen memory change.
- **Nand2Tetris** ([nand2tetris.org](https://www.nand2tetris.org)): build a complete computer yourself, starting from a single logic gate, then write its assembler and compiler.
- ***Code* by Charles Petzold**: a warm, readable book on how bits, switches and circuits become a computer.
