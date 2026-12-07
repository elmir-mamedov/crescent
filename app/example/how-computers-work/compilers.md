---
title: Compilers
id: 2nwovf6m8w892
order: 5
tags:
  - compilers
  - assembly
  - x86-64
  - arm64
  - basics
summary: >-
  How a compiler turns code written for people into instructions for a CPU:
  tokenizing, parsing into a tree, optimizing and generating machine code.
---
# Compilers

[[id:1svdl3cvyf7ma|Assembly]] is readable, but writing a whole program one instruction at a time is like building a house one grain of sand at a time. You have to choose every register, count every byte, and rewrite everything for each kind of CPU. **High-level languages** such as C, Rust, Go or Swift let you write what you mean, like `y = a + b * 2`, and a program called a **compiler** works out the instructions.

## What a compiler does

A **compiler** translates a program written in one language, the **source code**, into another language that is closer to the machine. A C compiler such as `gcc` or `clang` turns C into instructions for one particular kind of CPU.

Here is a tiny C function:

```c
int square(int x) {
    return x * x;
}
```

and here is what `gcc` (with optimization turned on, `-O2`) produces for an Intel or AMD CPU:

```asm
square:
    imul edi, edi     ; edi = edi * edi
    mov  eax, edi     ; copy the result into eax
    ret               ; return to whoever called us
```

Three instructions. The compiler knows the rules of the CPU and of the operating system. On Linux and macOS for x86-64, a function's first whole-number argument arrives in the register `edi`, and its result must be left in `eax`. These rules are called the **calling convention**, and they let code compiled at different times, even by different compilers, call each other.

## Inside the compiler

A compiler works in stages. Each stage turns the program into a form a little closer to machine code.

![From source code to a runnable program: the compiler (tokenize, parse, optimize, generate code), then the assembler, then the linker](_assets/compiler-pipeline.svg)

### 1. Tokenize: from characters to words

To the computer, source code starts out as a sequence of characters (stored as [[id:34utgxl0iz24y|bytes]], of course). The first stage, the **lexer** or tokenizer, groups them into **tokens**, the words of the language: `return`, `x`, `*`, `x`, `;`. Spaces and comments are thrown away.

### 2. Parse: from words to a tree

The **parser** checks that the tokens follow the language's grammar and builds a **syntax tree** that shows how they fit together. The tree captures meaning that a flat list of words can't, such as the rule that multiplication happens before addition:

![Parsing y = a + b * 2: the tokens become a tree, and because * sits below +, b * 2 is worked out first](_assets/syntax-tree.svg)

If the tokens don't fit the grammar, for example because of a missing semicolon or an unclosed bracket, this is where the compiler stops and reports an error.

### 3. Optimize: find a better way

Next, the compiler looks for ways to make the program faster or smaller without changing what it does. A simple example is **constant folding**. If you write

```c
int five(void) {
    return 2 + 3;
}
```

the compiler does the addition itself, while compiling, and the finished program never adds anything:

```asm
five:
    mov eax, 5
    ret
```

Real compilers apply hundreds of improvements like this. Without optimization (`gcc -O0`), the `square` function above becomes seven instructions that save `x` into memory and load it back again. With optimization (`gcc -O2`), it becomes the three you saw.

### 4. Generate: choose real instructions

Finally, the **code generator** picks actual instructions for the target CPU and decides which values live in which [[id:0e175vtyyvv49|registers]], a job called **register allocation**. A CPU has only a handful of registers, so deciding what to keep in them and what to move out to memory is one of the hardest and most important things a compiler does.

## After the compiler: assembler and linker

The compiler's output then goes to the **assembler** (see [[id:1svdl3cvyf7ma|Machine Code and the Assembler]]), which produces an **object file** full of machine code. Real programs are built from many source files and libraries, so one more tool, the **linker**, joins all the pieces together and fills in the addresses that let one piece call another. The result is a program you can run. When you type `gcc square.c`, gcc runs all of these steps for you, one after another.

## One program, many CPUs

Because the compiler is the part that knows about the CPU, the same source code can be compiled for completely different processors. Here is `square` compiled for an Intel/AMD PC and for an Apple M-series Mac:

![The same C function compiled for two different CPUs: x86-64 and ARM64 get completely different bytes](_assets/same-code-two-cpus.svg)

The bytes have nothing in common, because the two CPUs speak different instruction sets. This is why a program must be compiled separately for each kind of processor, and why software sometimes comes in "Intel" and "Apple Silicon" versions.

## Compilers and interpreters

Not every language is compiled to machine code ahead of time. Python, for example, is usually run by an **interpreter**: its standard implementation first translates your code into a simpler form called *bytecode*, and then a program reads that bytecode and carries it out one step at a time. Interpreters start quickly and are flexible, but that extra layer of work makes them slower.

Many languages, including Java and JavaScript, mix both approaches. They begin by interpreting, then compile the busiest parts of the program into machine code while it runs, a technique called **just-in-time (JIT) compilation**. Either way, at the very bottom, the CPU is always running machine code.

## Try it yourself

The best way to build a feel for compilers is **Compiler Explorer** at [godbolt.org](https://godbolt.org). Type C (or Rust, Go, Swift …) on the left and watch the assembly appear on the right as you type, with each line coloured to match the source line that produced it. Some things to try:

- Replace `x * x` with `x * 2`. The compiler may avoid the multiplication altogether and use a cheaper instruction.
- Type `-O0` or `-O2` into the compiler options box and compare the output.
- Choose an ARM64 compiler from the list and compare it with x86-64.

## Key ideas

- A **compiler** translates source code written for people into instructions for a specific CPU.
- It works in stages: **tokenize**, **parse** into a syntax tree, **optimize**, **generate** code.
- The **assembler** then turns the assembly into machine code, and the **linker** joins the pieces into a program you can run.
- The same source code can be compiled for different CPUs, producing completely different bytes.

## Sources

- All compiler output on this page was produced with GCC 13.3 (x86-64) and Clang 18 (ARM64, `--target=aarch64-linux-gnu`), and the bytes were read with `objdump`.
- The argument and result registers follow the System V AMD64 calling convention used by Linux and macOS.

**Back to the start:** [[id:26rowq2t45r5k|How Computers Work]]
