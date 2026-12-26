# Contributing to einvoice-read

We welcome bug reports, questions and pull requests, in English or German.

## Report a bug or ask for a feature

Open an issue at https://github.com/Fabi-SPL/einvoice-read/issues. Please tell us:

- the command you ran and your Node.js version (`node -v`),
- what you expected and what you got,
- the file, if it is a public sample (the KoSIT test suite or the ZUGFeRD corpus) or a copy with every name, address, VAT id and IBAN replaced.

Real invoices hold personal and business data, so please never attach one as it is. A security problem goes by email instead, see [SECURITY.md](SECURITY.md).

We reply to every issue, also when the answer is that we will not change it.

## How pull requests work

1. Fork the repository and make a branch from `main`.
2. Keep one change per pull request, and say in its description what it changes and why.
3. Run the check (below) and paste its last line in the description.
4. Open the pull request against `main`. GitHub runs the same check on every push (`.github/workflows/run.yml`), and its run page shows the whole table.
5. We read every pull request, then merge it, ask for a change or say why not.

## What a change needs

- Plain Node.js and nothing to install. The reader uses only Node's own modules, so a change adds no package. We run it on Node 24.
- ES modules (`.mjs`). JavaScript always runs module code in strict mode, so mistakes that would pass silently in older scripts stop with an error.
- A test for new behaviour. The check compares every count and every value with `expected.json` and `expected-pdf.json`. A change that reads something new adds a public sample to `samples.json` or `samples-pdf.json`, with its SHA-256 and a fixed commit of its source, and the expected values it must give. A fix for a file that read wrongly adds that file, or a public one with the same fault.
- True numbers in the README. If a change moves a count or a value, `README.md` and `README.de.md` change in the same pull request.

## Run the check

```
node run.mjs
```

It downloads the public test files at one fixed commit each, checks each file by its SHA-256, reads them and compares every count and value with ours. The last line reads `SAME` when all of them match, and the exit code is 0 only then.

Then `node test-hidden.mjs` builds 20 files from two of those samples, half of them with an old total left where a reader might take it by mistake, and checks what the reader makes of each. A fix for a value read from the wrong place adds its case there.

`node test-guard.mjs` puts six files that hang the reader or fill its memory in front of a good invoice. Each must get a row with its reason, and the good one must be read. It takes about a minute. A fix for such a file adds its case there.

The second reader, written apart from the first with Python's own XML parser, compares all values of the XRechnung set:

```
python3 check.py samples result.json
```

## Licence

Contributions are accepted under the Apache License 2.0 of this repository, as its section 5 says. See [LICENSE](LICENSE).
