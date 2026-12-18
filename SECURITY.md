# Security policy

## Supported versions

We publish no numbered releases yet. We fix security problems on the `main` branch, so please test against its newest commit.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Email hello@keled.de with "Security: einvoice-read" in the subject, and tell us:

- what someone could do with it, and with which kind of file or input,
- the steps, or a small file that shows it, made with invented data only,
- the commit you tested.

Your report stays between you and us until a fix is on `main`. We confirm that we received it within 14 days, tell you what we found, and fix a confirmed problem on `main`. If you like, we name you in the commit that fixes it.

## What we treat as a security problem

The reader opens XML and PDF files that come from outside. We treat it as a security problem when a file:

- makes the reader run without end, or use memory far out of proportion to the file's size,
- makes the reader read or write any file other than the folder and the output file you named,
- makes the reader report an amount, a date or a party that is not the one in the invoice, without saying so.
