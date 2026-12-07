---
title: Bytes
id: 34utgxl0iz24y
order: 1
tags:
  - bytes
  - binary
  - hexadecimal
  - ascii
  - basics
summary: >-
  Eight bits make a byte: how to read one as a number, write it in
  hexadecimal, and why the same byte can be a number, a letter or a colour.
---
# Bytes

A single [[id:2bb39dvcps4zl|bit]] is too small to be useful by itself, so computers handle bits in groups. The standard group is eight bits, called a **byte**. Sizes of memory and files are counted in bytes: a kilobyte is about a thousand bytes, a megabyte about a million, a gigabyte about a billion.

One byte has 2⁸ = 256 possible patterns, from `00000000` to `11111111`.

## Reading a byte as a number

We write everyday numbers in base 10: each position is worth ten times the position to its right. In 365, the 3 is worth 300, the 6 is worth 60 and the 5 is worth 5.

Binary is the same idea in base 2: each position is worth **twice** the position to its right. In a byte, the eight positions are worth 128, 64, 32, 16, 8, 4, 2 and 1. To read a byte as a number, add up the values of the positions that hold a 1.

![Reading the byte 01000001: each position is worth twice the one to its right; 64 + 1 = 65](_assets/byte-place-values.svg)

The rightmost bit is called **bit 0** and the leftmost **bit 7**; bit *n* is worth 2ⁿ. The smallest byte, `00000000`, is 0. The largest, `11111111`, is 128 + 64 + 32 + 16 + 8 + 4 + 2 + 1 = 255. That is why the number 255 turns up so often in computing: it is the biggest number one byte can hold.

### Counting in binary

Counting works just like counting in decimal, except that you run out of digits after 1 instead of after 9.

<!-- kb25:note id=4q226nbq kind=remark at=2026-11-29T10:51:25Z
> decimal

= base-ten
-->
| decimal | binary |
|---|---|
| 0 | 0000 |
| 1 | 0001 |
| 2 | 0010 |
| 3 | 0011 |
| 4 | 0100 |
| 5 | 0101 |
| 6 | 0110 |
| 7 | 0111 |
| 8 | 1000 |

Going from 7 to 8 is like going from 999 to 1000: every 1 rolls over to 0, and a new 1 appears on the left.

## Hexadecimal: a shorthand for bytes

<!-- kb25:note id=6mn928nr kind=highlight at=2026-11-29T10:52:32Z
> so after 0–9 it uses the letters a–f for ten to fifteen.
-->
Long strings of 0s and 1s are hard for people to read and easy to miscopy. Programmers therefore write bytes in **hexadecimal** (*hex* for short), which is base 16. Hex needs sixteen digits, so after 0–9 it uses the letters a–f for ten to fifteen.

Four bits have exactly 16 patterns, so **one hex digit stands for exactly four bits**, and a byte is always exactly two hex digits. To convert, split the byte down the middle and look up each half.

![Hexadecimal: split a byte into two groups of four bits, and write each group as one digit; 0100 0001 is 0x41](_assets/byte-to-hex.svg)

| bits | hex | | bits | hex |
|---|---|---|---|---|
| 0000 | 0 | | 1000 | 8 |
| 0001 | 1 | | 1001 | 9 |
| 0010 | 2 | | 1010 | a |
| 0011 | 3 | | 1011 | b |
| 0100 | 4 | | 1100 | c |
| 0101 | 5 | | 1101 | d |
| 0110 | 6 | | 1110 | e |
| 0111 | 7 | | 1111 | f |

Hex numbers are usually written with `0x` in front so you don't mistake them for decimal: `0x41` is 65, `0xff` is 255, and `0x10` is 16. Hex changes nothing about the bits; it is only a way of writing them down. You'll meet it everywhere: in memory addresses, in colours on web pages (`#ff8800`), and in machine code.

## The same byte can mean different things

This is the most important idea on the page: **a byte has no meaning by itself**. `01000001` is just a pattern. It means whatever the program reading it has agreed it means.

- Read as a number, it is **65**.
- Read as text using **ASCII**, an old agreement that gives each English letter, digit and symbol a number, it is the letter **A**. B is 66, C is 67, and lowercase a is 97.
- Read as the brightness of a pixel on a scale from 0 to 255, it is a dark shade, about a quarter of the way to full.

The computer has no idea which reading is "right". If a program reads the bytes of a photo as if they were text, you get gibberish: the bytes didn't change, only the agreement did.

### Try it

Flip the bits below and watch the same byte being read four ways at once. Some things to try:

- Click **A**, then flip bit 5. Uppercase and lowercase letters differ by exactly one bit, the one worth 32.
- Click **+1** several times and watch the 1s roll over from the right.
- Click **255**, then **+1**. A byte has only eight bits, so it *overflows* and wraps around to 0.
- Click **×2**. Shifting every bit one place left doubles the number, just as adding a 0 to the end of a decimal number multiplies it by ten.

![Byte explorer: flip eight bits and see them as a number, in hex, as a letter and as a shade](_assets/byte-explorer.html =x340)

## Bigger numbers use several bytes

One byte can't count past 255, so bigger numbers use several bytes together. Two bytes (16 bits) reach 65,535, four bytes (32 bits) about 4.3 billion, and eight bytes (64 bits) about 18 quintillion.

When a number several bytes long is stored in memory, most computers today store its **lowest byte first**. The four-byte number 5 is stored as `05 00 00 00`, and the four-byte number `0x2000` as `00 20 00 00`. This order is called **little-endian**. It looks backwards to people, but you'll see it in every example of machine code in these pages.

Text beyond English, such as č and ř, other alphabets and emoji, uses an agreement called **UTF-8**, in which one character takes between one and four bytes.

## Negative numbers

Bits can also represent negative numbers. The usual agreement, called **two's complement**, is simple: in a *signed* byte, bit 7 is worth **−128** instead of +128, and all the other positions keep their usual values.

So `11111100` (hex `fc`) read as a signed byte is −128 + 64 + 32 + 16 + 8 + 4 = **−4**, while read as an unsigned byte it is 252. Again, the bits are identical; only the agreement differs. You'll meet this exact byte inside a real instruction on the [[id:1svdl3cvyf7ma|machine code]] page.

## Key ideas

- A **byte** is eight bits: 256 patterns, or the numbers 0 to 255.
- Each bit position is worth twice the one to its right: 128, 64, 32, 16, 8, 4, 2, 1.
- One **hex** digit is four bits, so a byte is two hex digits, such as `0x41`.
- A byte means whatever its reader agrees it means: a number, a letter, a colour, or part of an instruction.
- Multi-byte numbers are usually stored lowest byte first (**little-endian**).

**Next:** [[id:0ybq02dr8ajo6|Memory and the CPU →]]
