---
title: Machine Code and the Assembler
id: 1svdl3cvyf7ma
order: 4
tags:
  - machine-code
  - assembly
  - assembler
  - x86-64
  - basics
summary: >-
  Instructions are bytes the CPU decodes bit by bit; assembly language gives
  them names, and the assembler translates those names back into bytes.
---
# Machine Code and the Assembler

The bytes a CPU runs are called **machine code**. They are the only language the CPU understands. On this page you'll decode some real machine code by hand, bit by bit, and then meet the tool that writes it for you: the **assembler**.

## Instructions are bytes with structure

Every instruction is a pattern of bits laid out according to rules written down by the CPU's designers. Those rules make up the [[id:0ybq02dr8ajo6|instruction set]], and for x86-64 they fill manuals thousands of pages long. Inside the CPU, the **decoder** is a circuit that splits each instruction into its parts and sends each part where it belongs.

Let's decode the four-instruction program from [[id:0e175vtyyvv49|Registers]].

### `b8 02 00 00 00` means `mov eax, 2`

The first byte, `b8`, is the **opcode**: the part that says what to do. The x86-64 manual says that the eight opcodes `b8` to `bf` all mean "copy the 4-byte number that follows into a register", and that the **last three bits of the opcode say which register**:

![The register is part of the opcode: b8, b9, ba, bb share their first five bits and differ in the last three, which give the register number](_assets/mov-opcode-bits.svg)

The register isn't named anywhere else: its number is *inside* the opcode's bits. That is decoding at its most literal. Wires from those three bit positions lead to the circuit that selects a register.

The other four bytes, `02 00 00 00`, are the number itself, stored lowest byte first, as explained on [[id:34utgxl0iz24y|Bytes]]: 2. A number written directly inside an instruction like this is called an **immediate**.

### `01 d8` means `add eax, ebx`

Here the opcode `01` means "add one 32-bit register into another". The second byte, called the **ModRM byte**, says which ones. It is split into three fields of 2, 3 and 3 bits:

![Decoding 01 d8: 01 means add; d8 splits into mod 11 (two registers), reg 011 (ebx), r/m 000 (eax), so it is add eax, ebx](_assets/add-modrm-bits.svg)

- `mod` = `11` says both operands are registers. Other values would mean one of them is in memory.
- `reg` = `011` = 3, which is `ebx`: the value being added.
- `r/m` = `000` = 0, which is `eax`: where the result goes.

So `01 d8` means `eax = eax + ebx`. The register numbers are the same ones the `mov` instructions used.

### `89 04 25 00 20 00 00` means `mov [0x2000], eax`

The opcode `89` means "copy a register into a register or into memory". Its ModRM byte, `04`, splits into `mod` = `00`, `reg` = `000` (`eax`, the register being copied) and `r/m` = `100`, which means "the address is described in one more byte". That byte, `25`, says "the address is simply a number, written out in full in the next four bytes". And `00 20 00 00` is that number, lowest byte first: `0x2000`.

Seven bytes, just to say "store `eax` at address `0x2000`". x86 is famous for this kind of complexity: its instructions can be anywhere from 1 to 15 bytes long. ARM64 took the opposite approach: every instruction is exactly 4 bytes, with its fields always in the same positions. Both designs work; they make different trade-offs.

## Assembly language: names for instructions

Writing machine code by hand is possible, and early programmers really did it, but it is slow and very easy to get wrong. **Assembly language** gives each instruction a short readable name, called a **mnemonic** (`mov`, `add`, `jnz` …), and lets you write register names and ordinary numbers. Each line of assembly stands for exactly one machine instruction.

An **assembler** is the program that translates assembly text into machine code. Most of its work is lookup and packing: find the right opcode, fill in the bit fields, and write out the bytes.

![The assembler turns each line of assembly into bytes of machine code](_assets/assembler-translation.svg)

Because each line matches exactly one instruction, the translation also works backwards. A **disassembler** turns machine code back into assembly, which is how you can look inside any program on your computer and read its instructions.

There are two common ways of writing x86 assembly. These pages use **Intel syntax**, where the destination comes first: `mov eax, 2`. Many Linux tools default to **AT&T syntax**, which writes the same instruction as `movl $2, %eax`, with the destination last. Same bytes, different spelling.

## Labels: the assembler does the counting

An assembler does one more important job. It lets you give a name, called a **label**, to a place in your program, and it works out the addresses for you. Here is a loop that counts down from 3:

```asm
    mov ecx, 3      ; start a counter at 3
again:
    dec ecx         ; subtract 1 from ecx
    jnz again       ; if the result was not zero, jump back to "again"
```

`dec` subtracts 1 and sets the zero flag when the result becomes 0. `jnz` ("jump if not zero") checks that flag. If the flag is not set, the jump puts the address of `again` into `rip`, instead of letting `rip` move on to the next instruction. This is how every loop and every `if` works at the bottom: a flag, and a jump that changes `rip`.

In machine code, the jump is stored as `75 fc`. The `75` means "jump if not zero", and `fc` says **how far** to jump, counted from the end of the jump instruction:

![A loop in machine code: jnz again is stored as 75 fc, where fc means jump back four bytes](_assets/jump-offset.svg)

Read as a signed byte, `fc` is −4 (see *Negative numbers* on [[id:34utgxl0iz24y|Bytes]]), so the jump goes back four bytes, exactly to `dec ecx`. Without an assembler you'd have to count those bytes yourself, and count them again every time you changed the code. With one, you write `again` and it does the arithmetic.

## Try it yourself

Every byte on this page came from a real assembler, and you can produce them yourself. Save this as `demo.s`:

```asm
.intel_syntax noprefix
mov eax, 2
mov ebx, 3
add eax, ebx
```

**On a Mac** (with Xcode's command-line tools installed), run:

```sh
clang --target=x86_64-apple-macos -c demo.s -o demo.o
objdump -d --x86-asm-syntax=intel demo.o
```

**On Linux**, run:

```sh
gcc -c demo.s -o demo.o
objdump -d -M intel demo.o
```

Either way, you'll see each instruction next to its bytes: `b8 02 00 00 00`, `bb 03 00 00 00`, `01 d8`. Change a register or a number, run it again, and watch which bits move. (On an Apple Silicon Mac, the `--target` option asks for Intel machine code even though your own CPU speaks ARM64.)

## Key ideas

- **Machine code** is bytes laid out by strict rules. An **opcode** says what to do; other fields say which registers and which numbers.
- **Decoding** means splitting those bits into fields. Sometimes the register number sits inside the opcode itself.
- **Assembly language** gives each instruction a readable name. The **assembler** translates it into bytes, one instruction per line.
- **Labels** let the assembler calculate addresses and jump distances for you.

## Sources

- Instruction formats: Intel® 64 and IA-32 Architectures Software Developer's Manual, Volume 2 ([Intel](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html)); see also the [MOV](https://www.felixcloutier.com/x86/mov) and [ADD](https://www.felixcloutier.com/x86/add) reference pages.
- All bytes were produced with LLVM 18 (`llvm-mc`, `clang`) and GNU binutils (`as`, `objdump`), and the commands above were run to check them.

**Next:** [[id:2nwovf6m8w892|Compilers →]]
