# NCP duplicate-computation memory canary — 2027-01-01 KST

Evidence: user-provided NCP console screenshots (around 01:01 and 01:04 KST). Node v22.24.0, benchmark source from commit ac9d77367c7a. Each scope used three separate fresh processes per variant, resident synthetic OHLCV fixtures, frozen engine strategy modules, no market requests or production changes. The figures are Node process peak RSS medians, not whole-server or production-search memory. Exact detailed values can be rechecked against the original console output.

| Scope | Baseline peak | Dedup peak | Median RAM saved | Approximate analysis elapsed medians |
|---|---:|---:|---:|---:|
| 60 | 75.73 MiB | 76.55 MiB | -0.82 MiB (increase) | 271 ms → 214 ms |
| 492 | ~149 MiB | ~148.6 MiB | +0.4 MiB (0.27%) | 850 ms → 685 ms |

Both screenshots show DARK_DEDUP_RAM_PASS and digestMatch=true. This is not an end-to-end five-strategy acceptance or a real-market memory measurement. No material RAM saving demonstrated; retain shadow-only as a CPU/time optimization candidate pending full regression, repeated live-like benchmarks and explicit production approval. No production deployment performed. Priority for RAM should be measured data residency, incremental collection, bounded buffering and full-process peak profiling. Preserve P01-01~18, five strategies, freshness/actual trades and approved operating schedule.
