---
title: Kinds of Memory
id: 003y6eroowldh
tags:
  - memory
  - ram
  - cache
  - storage
  - ssd
  - basics
summary: >-
  Registers, cache, RAM, SSDs, hard disks and firmware ROM: what each kind of
  memory is made of, how fast and how big it is, and why a computer needs all of
  them.
---
# Kinds of Memory

A computer has not one memory but several. [[id:0ybq02dr8ajo6|Memory and the CPU]] pictured memory as a single long row of numbered boxes, and that is how a running program sees it. In the hardware, though, the bytes live in several different kinds of memory. They differ in four ways: how fast they are, how much they hold, how much they cost per byte, and whether they keep their contents when the power goes off.

These are the main kinds, from fastest to slowest:

| kind | made of | where it is | typical size in a PC | survives power-off? |
|---|---|---|---|---|
| **Registers** | fast transistor circuits | inside each CPU core | about 1 KB | no |
| **Cache** (L1, L2, L3) | SRAM | on the processor chip | 32 KB to about 100 MB | no |
| **RAM** (main memory) | DRAM | memory chips next to the processor | 8–64 GB | no |
| **SSD** | NAND flash | a drive inside the computer | 0.5–4 TB | yes |
| **Hard disk** | magnetic platters | a drive inside the computer | 2–30 TB | yes |
| **Firmware ROM** | flash (once true ROM) | a small chip on the motherboard | a few to tens of MB | yes |

Registers, cache and RAM are **memory** in the strict sense. SSDs and hard disks are **storage**. The rest of this page explains why a computer needs all of them and how each one works.

## Why one kind is not enough

No technology is fast, large, cheap and permanent all at once. The fastest memory uses several transistors for every bit and has to sit right next to the CPU's circuits, where space is scarce, so there can only be a little of it. Memory that packs bits densely and cheaply is slower to reach. The cheapest kinds, which also keep their data without power, are slower still.

Computers therefore combine several kinds into a **memory hierarchy**: a little very fast memory at the top, more and slower memory below it, and so on down to storage that is enormous, cheap and slow. The data the CPU is working on right now is kept near the top, and everything else waits further down.

![The memory hierarchy: registers, L1, L2 and L3 cache, RAM, SSD and hard disk, each bigger and slower than the one above. If reading a register took one second, RAM would take about seven minutes and a hard disk over a year](_assets/memory-hierarchy.svg)

Differences measured in nanoseconds are hard to picture, so the figure stretches time: if reading a register took one second, a read from RAM would take about seven minutes, and a random read from a hard disk more than a year. From the top of the hierarchy to the bottom, the time to read grows by a factor of about 40 million.

## Two questions that sort them

Every kind of memory can be placed by answering two questions.

**Does it keep its contents without power?** Memory that loses everything when the power goes off is called **volatile**: registers, cache and RAM. Memory that keeps its contents is **non-volatile**: SSDs, hard disks and the firmware chip. This is why unsaved work disappears in a power cut, and why a computer needs a drive at all.

**Can the CPU reach it directly?** The CPU reads and writes registers and RAM with ordinary instructions: registers by name, RAM by [[id:0ybq02dr8ajo6|address]]. The cache needs no instructions of its own, because the hardware consults it automatically whenever the CPU reads or writes RAM. Storage is different. A drive is a separate device, connected over a cable or a bus such as PCI Express, and the CPU cannot point at a single byte on it. Instead, the operating system asks the drive for whole **blocks**, usually 4 KB each, and the drive copies them into RAM. That is why a program is copied from the drive into RAM before it runs.

In everyday speech the word "memory" blurs this line. A phone sold with "8 GB RAM, 256 GB" has 8 GB of memory and 256 GB of storage.

## Registers

Registers are the top of the hierarchy: a few dozen storage slots built into each CPU core, each holding one value of 64 bits or more. Even counting the wide **vector registers** that modern CPUs use to process many numbers at once, they add up to around a kilobyte, a few kilobytes at most. They are the only memory a program names explicitly, in nearly every instruction, as in `add eax, ebx`. [[id:0e175vtyyvv49|Registers]] covers them in detail.

## Cache: fast copies on the processor chip

The **cache** is a small, fast memory on the processor chip that keeps copies of recently used parts of RAM. Programs never ask for it by name. Whenever the CPU reads an address, the hardware first checks whether the cache holds a copy, and only if it does not does the request go out to RAM.

### How SRAM stores a bit

Cache is made of **SRAM** (static RAM). Each bit is held by a small circuit of usually six transistors. Four of them form two inverters, circuits that output the opposite of their input, wired in a loop so that each keeps the other steady: the loop holds either 0 or 1 for as long as the power is on. The other two transistors connect the cell to the wires used to read and write it. "Static" means the bit stays put by itself, without the refreshing that DRAM needs (see below). SRAM is very fast, but six transistors per bit take up a lot of chip area, so even a large cache holds only megabytes.

![An SRAM cell: two inverters wired in a loop hold one bit, and two access transistors connect it to the bit lines when the word line selects it](_assets/sram-cell.svg)

### Three levels

Most processors have three levels of cache, each larger and slower than the one before:

- **L1** (level 1) is the smallest and fastest: 32–128 KB in each core, split into one cache for instructions and one for data.
- **L2** holds about 1–3 MB per core.
- **L3** holds tens of megabytes, shared by all the cores on the chip.

Apple's M-series chips arrange the levels a little differently, with a large L2 shared by a group of cores and a final cache shared by the whole chip, but the idea is the same.

When the CPU needs a byte, it looks in L1, then L2, then L3, then RAM. Finding the data in a cache is a **cache hit**. Not finding it is a **cache miss**: the data must come from further down, and it is copied into the caches on the way back so that it is close at hand next time. When a cache is full, the hardware makes room by discarding something that has not been used for a while.

### Why a small cache helps so much

A cache of a few megabytes in front of gigabytes of RAM sounds too small to matter. It works because programs are predictable in two ways, known together as **locality**:

- **Temporal locality:** data used recently is likely to be used again soon. A loop runs the same instructions and updates the same counter over and over.
- **Spatial locality:** data next to recently used data is likely to be used soon. Instructions run one after another, and programs often walk through a list one element at a time.

The cache takes advantage of both. It keeps recently used data, and it never fetches a single byte: it copies a whole **cache line**, usually 64 bytes of neighbouring addresses, in one go. As a result most reads are served from the cache, and the CPU only occasionally has to wait for RAM.

The simulator below shrinks a cache down to two lines of four bytes each. Choose a reading pattern and press **Play**. Reading in order misses only once per line, because each miss brings in the next few bytes as well. Jumping around misses on every read. Reading the same bytes a second time hits every time.

![A cache simulator: compare 16 reads in order, jumping around, and over the same bytes twice, and see the hits, misses and total time of each](_assets/cache-locality.html =x600)

This is why code which reads memory in order runs much faster than code which jumps around in it, even when both read the same number of bytes.

## RAM: main memory

**RAM** (random-access memory) is the computer's main memory: the long row of numbered boxes from [[id:0ybq02dr8ajo6|Memory and the CPU]], holding the programs that are running and the data they work on. "Random access" means that any address can be read about as quickly as any other, in any order, unlike a tape, which must wind to the right spot first.

### How DRAM stores a bit

RAM is made of **DRAM** (dynamic RAM). Each bit is a tiny electric charge held in a **capacitor**, a component that stores charge, together with a single transistor that acts as a gate between the capacitor and the wires used to read and write it. A charged capacitor means 1, an empty one 0. With only two components per bit, against six transistors for SRAM, DRAM packs billions of bits onto a chip cheaply. That is why RAM is measured in gigabytes and cache in megabytes.

The catch is in the word *dynamic*. The charge in each capacitor slowly leaks away, so the memory must constantly **refresh** itself: read each row of bits and write it back again at full strength. The industry standard requires every row to be refreshed at least once every 64 milliseconds.

The simulation below stores one byte, the letter Z, in eight DRAM cells. Watch the charge of each 1 sink between refreshes and jump back up at each refresh. Then switch the refresh off and see what happens to the letter.

![Eight DRAM cells holding the letter Z: the charge leaks between refreshes, and with the refresh switched off the byte decays](_assets/dram-refresh.html =x440)

The leaking charge is also why RAM forgets everything as soon as the power is cut, because without power there is no refresh. DRAM is slower than SRAM partly because sensing such a tiny charge takes time, and partly because the memory chips sit off the processor chip, centimetres away rather than micrometres.

### The forms RAM comes in

- **Desktop PCs** use removable modules, or "sticks", of **DDR5** memory (DDR4 in older machines).
- **Laptops and phones** mostly use **LPDDR**, a low-power variant, soldered to the board or packaged right next to the processor.
- **Graphics cards** carry their own fast RAM, called **VRAM** (of the types GDDR or HBM), for the images and textures they work on.
- **Apple's M-series Macs** have a single pool of **unified memory** that the CPU and the graphics processor share.

## Storage: SSDs and hard disks

### SSDs: flash memory

An **SSD** (solid-state drive) stores data in **NAND flash**, the same kind of memory found in USB sticks, memory cards and phones. A flash cell is a transistor with an extra gate, the **floating gate**, that is completely surrounded by insulation, so electrons pushed onto it are trapped there. Trapped electrons make the transistor harder to switch on, and the drive reads that difference back as bits. Because the insulation holds the electrons in place for years, flash keeps its data without power. Most cells today store three or four bits each, by telling apart 8 or 16 different amounts of trapped charge.

![A flash cell stores bits as electrons trapped on an insulated floating gate; two levels of charge give 1 bit per cell, eight levels give 3 bits](_assets/flash-cell.svg)

Flash has two quirks, which a small computer inside the drive, the **controller**, hides from the rest of the system:

- **It cannot simply overwrite data.** Flash is written in pages of a few kilobytes but can only be erased in much larger blocks of many pages. The controller writes changed data to fresh pages and clears out the old ones in the background.
- **It wears out.** Pushing electrons through the insulation slowly damages it, so each cell survives only a limited number of erase cycles: roughly 3,000 for the common three-bit cells and roughly 1,000 for four-bit cells, whose finer levels leave less room for error. The controller spreads writes evenly across all the cells, a technique called **wear levelling**, so that a typical drive lasts for many years of normal use.

A random read from a modern SSD takes roughly 0.1 ms. That is about a thousand times slower than RAM, but about a hundred times faster than a hard disk.

### Hard disks: magnetism

A **hard disk drive** (HDD) stores bits magnetically. Inside are rigid platters coated with magnetic material, spinning at typically 5,400 to 7,200 revolutions per minute. A read/write head on a moving arm floats a few nanometres above each surface. Every bit is a tiny region of the coating magnetised in one direction or the other, and the head reads and writes bits by sensing and setting that direction. Magnetisation stays put without power.

To read a random block, the arm must first swing to the right track, which is called **seeking**, and then wait for the spinning platter to bring the right spot under the head. Together these take around 10 ms, which makes hard disks by far the slowest level of the hierarchy. Reading a long run of consecutive blocks is much faster, because the head stays put while the data streams past underneath. Try both kinds of read below: a random block pays for the seek and the wait every time, while a run of blocks pays for them only once.

![A hard disk seen from above: read one random block or eight blocks in a row, and see how the time splits between seeking, waiting for rotation and reading](_assets/hard-disk-read.html =x420)

Hard disks are still the cheapest storage per terabyte, so they remain in use for backups, archives and data centres, while SSDs have replaced them as the main drive in most computers.

Below the hard disk, the hierarchy continues with **magnetic tape** for long-term archives and with storage reached over a network, such as cloud storage.

## ROM and firmware: memory for starting up

When a computer is switched on, its RAM is empty, so the very first instructions the CPU runs must come from non-volatile memory. They belong to the **firmware**, a small program kept on a chip on the motherboard. On PCs the firmware is called **UEFI**, or in older machines the **BIOS**. It checks the hardware, finds a drive, and loads the operating system from it into RAM, which then takes over.

That chip was originally **ROM** (read-only memory), whose contents were fixed when the chip was made. A series of inventions then made ROM rewritable: **PROM** could be programmed once after manufacture, **EPROM** could be erased with ultraviolet light shone through a small window in the chip, and **EEPROM** could be erased electrically. Flash memory grew out of EEPROM, and today the firmware chip is almost always flash, which is why firmware can be updated. The name ROM has outlived the technology: some people call a phone's storage its "ROM", although it is flash memory like an SSD.

## Virtual memory is not a kind of chip

**Virtual memory** is a technique, not a type of hardware. The operating system and the CPU together give each running program its own private range of addresses, and translate them behind the scenes into real RAM addresses, in chunks called **pages** of usually 4 or 16 KB. One benefit is that programs cannot read or overwrite each other's memory: in the figure below, both programs have a page 0, but the two land in different parts of RAM.

![Virtual memory: each program's pages are mapped into RAM, or out to the swap file on the drive](_assets/virtual-memory.svg)

Another benefit is that when RAM runs short, the operating system can move pages that have not been used for a while out to the drive, into a **swap file** (on Windows, the *page file*), and bring them back when a program touches them again. In the figure, RAM is full, so program A's page 2 waits in the swap file. That makes RAM seem larger than it is, but the hierarchy shows the price: bringing a page back from an SSD takes about a thousand times longer than reading it from RAM. This is why a computer that is short of RAM becomes sluggish.

## Key ideas

- A computer combines several kinds of memory in a **hierarchy**, from small and fast to large and slow: registers, cache, RAM, then storage.
- **Volatile** memory (registers, cache, RAM) forgets everything without power; **non-volatile** storage (SSDs, hard disks, firmware flash) keeps it.
- The CPU reaches registers and RAM directly; storage is read in blocks that are first copied into RAM.
- Cache is **SRAM**, six transistors per bit: fast but costly. RAM is **DRAM**, one transistor and one capacitor per bit: dense, but it needs constant refreshing.
- The cache works because of **locality**: programs reuse recent data and the data next to it.

## Sources

- Access times follow the widely cited [Latency Numbers Every Programmer Should Know](https://gist.github.com/jboner/2841832) (about 100 ns for RAM, 150 µs for a random SSD read, 10 ms for a disk seek), updated with Chips and Cheese's measurements in [AMD's Ryzen 9950X: Zen 5 on Desktop](https://chipsandcheese.com/p/amds-ryzen-9950x-zen-5-on-desktop) (32 MB of L3 cache per chiplet, just over 70 ns to RAM). Exact figures vary between processors and drives.
- DRAM cells and the 64 ms refresh: Wikipedia, [Dynamic random-access memory](https://en.wikipedia.org/wiki/Dynamic_random-access_memory).
- SRAM cells: Wikipedia, [Static random-access memory](https://en.wikipedia.org/wiki/Static_random-access_memory).
- Flash cells, pages and blocks: Wikipedia, [Flash memory](https://en.wikipedia.org/wiki/Flash_memory). Approximate erase-cycle limits: TechTarget, [NAND flash wear-out](https://www.techtarget.com/searchstorage/definition/NAND-flash-wear-out).
- The hierarchy as a whole: Wikipedia, [Memory hierarchy](https://en.wikipedia.org/wiki/Memory_hierarchy).

**Back to:** [[id:0ybq02dr8ajo6|Memory and the CPU]] · **Related:** [[id:0e175vtyyvv49|Registers]] · **Back to the start:** [[id:26rowq2t45r5k|How Computers Work]]
