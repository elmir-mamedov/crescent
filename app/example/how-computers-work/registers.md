---
title: Registers
id: 0e175vtyyvv49
order: 3
tags:
  - registers
  - cpu
  - x86-64
  - basics
summary: >-
  The handful of tiny, very fast storage slots inside the CPU where the actual
  work happens, with a step-by-step simulator of real x86-64 instructions.
---
# Registers

A **register** is a small storage slot built directly into the CPU. It holds one value, which on today's computers is usually 64 bits (8 bytes). A CPU has only a few dozen registers, but almost every instruction it runs reads or writes at least one of them. If [[id:0ybq02dr8ajo6|memory]] is the CPU's library, registers are its hands.

## Why registers exist

Memory is big but, by the CPU's standards, slow. Fetching a value from RAM takes around 100 nanoseconds. That sounds instant, but the clock of a 4 GHz CPU ticks every quarter of a nanosecond, so one trip to RAM costs hundreds of ticks. Registers sit inside the CPU, right next to the ALU, and can be read within a single tick.

![How far away is the data? If reading a register took one second, the cache would take about four seconds and RAM about seven minutes](_assets/register-distance.svg)

So the CPU works like a person at a desk. It brings the few values it needs into registers, does the arithmetic there, and writes results back to memory when it is done.

Between registers and RAM sits the **cache**: a smaller, faster memory inside the processor chip that automatically keeps copies of recently used data, so that most reads don't have to travel all the way to RAM. You never name the cache in a program; it works by itself. Registers you name explicitly in every instruction.

## The registers of an x86-64 CPU

Each kind of CPU has its own set of registers with its own names. An x86-64 CPU (Intel or AMD) has 16 **general-purpose registers** that can hold any data you like:

`rax`, `rbx`, `rcx`, `rdx`, `rsi`, `rdi`, `rbp`, `rsp`, and `r8` to `r15`

A few registers have special jobs:

| register | job |
|---|---|
| `rip` | **instruction pointer**: the address of the next instruction to run |
| `rsp` | **stack pointer**: marks the top of the program's scratch area in memory, called the stack |
| `rflags` | **flags**: single bits that describe the result of the last calculation, such as "it was zero" |

An ARM64 CPU, as in Apple's M-series Macs and in phones, has 31 general-purpose registers named `x0` to `x30`, plus its own program counter and stack pointer. The names differ, the idea is the same.

### One register, several names

On x86-64, a register can be used at different widths. `rax` is the full 64 bits, `eax` means its lower 32 bits, `ax` its lower 16 bits, and `al` its lowest 8. These are not separate registers, only different-sized views of the same storage.

![One 64-bit register, rax, and its smaller names: eax is the lower 32 bits, ax the lower 16, al the lower 8](_assets/register-widths.svg)

The reason is history. Intel's 8086 processor of 1978 had 16-bit registers called `ax`, `bx` and so on. The 32-bit 80386 of 1985 *extended* them to `eax`, `ebx`, and the 64-bit chips of 2003 widened them again to `rax`, `rbx`. Each generation kept the old names working so that old programs would still run. The examples below use the 32-bit names `eax` and `ebx`, because 32 bits is plenty for small numbers.

## Watch a CPU work

Here is a tiny program of four instructions, stored in memory as bytes starting at address `0x1000`. It puts 2 into one register, 3 into another, adds them, and stores the result in memory at address `0x2000`.

<!-- kb25:note id=9pgejlpc kind=highlight at=2026-11-29T11:59:19Z
> mov eax, 2, are assembly language
-->
The words next to the bytes, such as `mov eax, 2`, are **assembly language**: a human-readable name for each instruction. The CPU never sees those words, only the bytes.

Press **Step** to move through the [[id:0ybq02dr8ajo6|instruction cycle]] one stage at a time: fetch, decode, execute. Watch `rip` move forward after each instruction, and watch the individual bits inside `eax` and `ebx` change.

![Step through four real x86-64 instructions and watch the registers and memory change](_assets/cpu-stepper.html =x480)

Some things worth noticing:

- **`rip` moves by different amounts:** 5 bytes, then 5, then 2, then 7. x86-64 instructions come in different lengths, and the CPU finds out each one's length while decoding it.
- **The arithmetic happens between registers.** The `add` instruction never touches memory; both numbers are already inside the CPU.
- **Memory changes only at the end,** when the last instruction sends the result out over the bus. In memory, the number 5 appears as `05 00 00 00`, lowest byte first, as explained on [[id:34utgxl0iz24y|Bytes]].
- **The bytes are real.** They are exactly what an assembler produces for these four instructions, and an Intel or AMD processor would run them as shown. Only the addresses `0x1000` and `0x2000` were chosen for readability.

## Flags: how the CPU remembers what just happened

Most arithmetic instructions also set **flags**, single bits in the `rflags` register that describe the result:

- the **zero flag** becomes 1 when the result is 0;
- the **sign flag** copies the result's top bit, which is 1 when the result is negative;
- the **carry flag** catches a bit that fell off the top, like the overflow you can produce in the byte explorer on [[id:34utgxl0iz24y|Bytes]].

Instructions that make decisions look at these flags. "Jump if not zero", for example, jumps only when the zero flag is 0. That is how every loop and every `if` in every program works at the bottom. You'll see one on the next page.

## Key ideas

- **Registers** are a few dozen tiny, very fast storage slots inside the CPU.
- The CPU loads values into registers, works on them there, and stores results back to memory.
- **`rip`** holds the address of the next instruction; **flags** record facts about the last result.
- On x86-64, `rax`, `eax`, `ax` and `al` are views of one register at different widths.

## Sources

- Typical access times (about 0.5–1 ns for the fastest cache, about 100 ns for RAM) follow the widely cited [Latency Numbers Every Programmer Should Know](https://gist.github.com/jboner/2841832), originally compiled by Peter Norvig and Jeff Dean. Exact figures vary between processors.
- The instruction bytes were produced with LLVM 18's `llvm-mc` assembler and checked with GNU `objdump`.

**Next:** [[id:1svdl3cvyf7ma|Machine Code and the Assembler →]]
