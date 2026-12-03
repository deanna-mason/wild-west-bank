# A card-authorization bank API on AWS Lambda

_Project name: Wild West Bank_


A serverless bank API that approves or declines card transactions. Credit-card clearinghouses send it a
request. It checks the account, moves the money in DynamoDB with a conditional write, logs the result, and
returns one of four fixed answers.

![Architecture: a clearinghouse calls the Lambda over HTTPS; the Lambda reads and writes DynamoDB and can post audit reports to an external URL](docs/diagrams/architecture.png)

## What it is

During my M.S. in Software Development, my class ran a payment-network simulation. Each graduate student
built and ran their own bank. Other students built the credit-card clearinghouses (CCHs) that sit
between merchants and banks. When a simulated customer "swiped a card," a clearinghouse called the right
bank's API and waited for an approve or decline.

This repo is my bank. I built it alone: the requirements, the database design, the Lambda, the deploy
pipeline, the tests and the reporting scripts. Other people's systems called it, so it had to
follow a contract and keep working while it was being used. Over the last week and a half of the simulation
it handled thousands of transaction requests from 19 clearinghouses, along with my own load tests.

## How it works

A clearinghouse sends one JSON `POST` per transaction:

```json
{
  "cch_name": "sample_cch",
  "cch_token": "replace-me",
  "account_holder_name": "Pecos Bill",
  "account_number": "1234567890",
  "transaction_type": "withdrawal",
  "card_type": "debit",
  "amount": "150.75"
}
```

The Lambda (`index.mjs`) handles it in a fixed order (the [flowchart](docs/diagrams/flowchart.png) shows each branch):

1. **Parse and check the body.** A missing body or missing field is a decline.
2. **Authenticate the clearinghouse.** `cch_name` + `cch_token` must match a row in the `CCH` table.
3. **Validate the account and inputs.** The holder name and account number must match a `BankAccounts`
   row, `transaction_type` must be `withdrawal` or `deposit`, `card_type` must be `debit` or `credit`, and the
   amount must be a positive number.
4. **Apply the transaction with one conditional DynamoDB write.** A debit withdrawal only succeeds if
   `CheckingAccountBalance >= amount`, and DynamoDB checks that condition on the write itself, so two requests
   arriving at once can't overdraw an account. A credit withdrawal reads the credit limit first, then
   writes with a condition that keeps `CreditUsed` under the limit.
5. **Log every request**, approved or not, to `TransactionLogs`. Account numbers are masked to the last four digits.

Every answer is one of exactly four messages, so clearinghouse code can match on them:

| HTTP | `message` | When |
|---|---|---|
| 200 | `Approved.` | The money moved |
| 400 | `Declined - Insufficient Funds.` | Not enough checking balance or credit |
| 400 | `Declined - Invalid Bank or Card Information.` | Bad body, missing field, unknown account, bad type or amount |
| 401 | `Error - Clearinghouse not authorized.` | Unknown clearinghouse name or token |

The 500 response also uses the `Error - Clearinghouse not authorized.` message, because the shared contract
allowed only these four strings.

The full request contract I gave the clearinghouse teams is in [docs/api.md](docs/api.md).

### The audit endpoint

`POST /audit` with `{ "url": "https://…" }` (plus optional filters for time range, clearinghouse, status or
the account's last four digits) collects the matching transactions and accounts and posts them as a JSON report
to that URL. The post makes up to four attempts with 2 s, 4 s and 8 s waits between them, and a 10 s timeout
on each attempt. If DynamoDB throttles the table scans, they retry too.

**Known limitations.** The audit endpoint follows the class simulation's contract, which had no login for
auditors, so this version has none either. A production version would need these changes:

- Require authentication on `/audit`.
- Only post to an allow-list of report destinations, never to any URL a caller supplies.
- Leave full account details out of the report.

### Data

Three DynamoDB tables: `BankAccounts`, `TransactionLogs` and `CCH`. The design and my reasons for the keys are in
[docs/db-design.md](docs/db-design.md). `BankAccounts.csv` holds 50 seed accounts. **All names and account
numbers in this repo are made up** (Pecos Bill, Sagebrush Sam, Tumbleweed Tess…).

## Delivery practice

This was a course in software development practices, so the process mattered as much as the code:

- **Requirements first.** [docs/requirements.md](docs/requirements.md) is the requirements document I wrote
  before any code: business context, scope, and functional and non-functional requirements. Some of it changed
  during the build (fraud freezing and the ASCII-art cowboy hat were cut, for example), which I think is honest to keep.
- **Database design before tables.** [docs/db-design.md](docs/db-design.md), with notes on where the shipped
  tables differ from the design.
- **Diagrams:** [context](docs/diagrams/context.png), [architecture](docs/diagrams/architecture.png),
  [sequence](docs/diagrams/sequence.png) and [flowchart](docs/diagrams/flowchart.png), all from Mermaid source
  in `docs/diagrams/*.mmd` (`scripts/render_diagrams.sh`).
- **User stories and a burndown.** I tracked the work as [25 user stories](docs/user-stories.md) (GitHub
  issues with MoSCoW and difficulty labels) and kept a weekly burndown of story points (110 points planned
  for weeks 6–16):

  ![Burndown chart: 110 story points, actual work tracks the ideal line and reaches zero in week 15](docs/images/burndown.png)

- **Staging, then prod, with no stored AWS keys.** GitHub Actions signs in to AWS through **OIDC** (a short-lived
  role, no access keys in the repo).
  - `deploy-staging.yml` runs on every push to `main`. It zips `index.mjs`, updates the function, publishes a
    new **immutable Lambda version**, and points the `staging` alias at it.
  - `promote-to-prod.yml` is manual. It reads the version the `staging` alias points to and points `prod`
    at **that same version**, without rebuilding, so prod runs exactly the code that was tested in staging.
- **Tests and smoke tests.** Unit tests cover every response message and status code against a mocked DynamoDB
  client. `scripts/smoke_test.sh` runs the same cases against a live deployment after a deploy.
- **Reporting.** `scripts/dump_transactions.py` exports the transaction log. `scripts/build_report.py` turns it
  into summary stats (max, average, success-to-failure ratio) and a per-clearinghouse chart for my business
  data validation report.

## How I built it with AI agents

I wrote the first version of the Lambda, the deploy workflows, the requirements, the DB design and the API
document myself. In the last part of the project I started working with Claude Code, and the commit history
shows the change:

- **Fixing a bug.** Credit withdrawals were failing because DynamoDB doesn't allow arithmetic
  inside a `ConditionExpression`. With Claude I changed the credit path to read the limit first and then write
  with a condition that compares against a precomputed value.
- **Spec → plan → tests → code.** For the final round of changes (moving every response to the shared message
  contract, resetting the data, redrawing the diagrams, and building the report), Claude and I wrote a design spec
  and a step-by-step plan first, and we worked from them. Then we wrote **failing tests first** for the
  response contract, changed the code until they passed, and updated the docs to match. The same plan
  produced the smoke test and the account-reset script, so I could check the live API before the other
  students' clearinghouses started calling it.
- **Tests protected later changes.** When the shared contract dropped from five messages to four, the change
  went through the tests, API document and diagrams together.

## Tech stack

- **Runtime:** Node.js (ES modules) on **AWS Lambda**, exposed through a Lambda function URL
- **Data:** **Amazon DynamoDB** through AWS SDK v3 (`@aws-sdk/lib-dynamodb`), using conditional updates
- **CI/CD:** **GitHub Actions**, AWS OIDC role, Lambda versions and aliases (`staging` → `prod`)
- **Tests:** Node's built-in test runner (`node --test`), Python `unittest`
- **Tooling:** Bash + AWS CLI (data reset, smoke test), Python (load generator, export, matplotlib report),
  Mermaid (diagrams)

## Running it

### Tests (no AWS needed)

```bash
npm ci
npm test                      # 10 Lambda handler tests

python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python -m unittest discover -s tests -p "test_*.py"   # 8 report-script tests
```

The `Tests` workflow (`.github/workflows/test.yml`) runs both suites on every push and pull request.

### Deploying your own copy

1. Create three DynamoDB tables:
   - `BankAccounts`: partition key `AccountHolderName`, sort key `AccountNumber`, both strings.
     Load `BankAccounts.csv` into it.
   - `TransactionLogs`: partition key `MerchantName`, sort key `ReceivedAt`.
   - `CCH`: partition key `Name`, sort key `Token`. Add a row for each clearinghouse you allow.
2. Create a Lambda function (Node.js 20+) named `processCardTransaction`, with `staging` and `prod`
   aliases and a function URL. Give its execution role read and write access to the three tables.
3. Create an IAM role GitHub can assume through OIDC (trusting `token.actions.githubusercontent.com` for this
   repo). It needs `lambda:UpdateFunctionCode`, `lambda:GetFunctionConfiguration`, `lambda:PublishVersion`,
   `lambda:GetAlias` and `lambda:UpdateAlias` on the function.
4. In the GitHub repo settings:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `AWS_ROLE_ARN` | The ARN of the role from step 3 |
   | Variable | `DEPLOY_ENABLED` | `true` (the staging deploy is skipped until this is set) |
   | Variable | `AWS_REGION` | Optional, defaults to `us-west-2` |
   | Variable | `LAMBDA_FUNCTION_NAME` | Optional, defaults to `processCardTransaction` |

5. Push to `main` to deploy to staging. Then run **Promote Staging to Prod** from the Actions tab.

### Helper scripts

Copy `.env.example` to `.env`, fill it in, and load it with `set -a; source .env; set +a`.

| Script | What it does |
|---|---|
| `scripts/smoke_test.sh` | Five live requests against `LAMBDA_URL`; checks each response message |
| `scripts/reset_accounts.sh` | Gives every seed account a fresh random balance (AWS CLI) |
| `scripts/generate_transactions.py` | Sends randomized transactions to the deployed API (load generator) |
| `scripts/dump_transactions.py` | Exports `TransactionLogs` to `transactions_export.csv` (needs `boto3`) |
| `scripts/build_report.py` | Turns that export into stats and a per-clearinghouse chart in `build/` |
| `scripts/render_diagrams.sh` | Re-renders the Mermaid diagrams (`fix_context_head.py` and `fix_sequence.py` tidy two of them) |

## About this repo

Built during my M.S. in Software Development at Utah Tech University. This public copy starts with a fresh
history. The classmate-facing data from the original (clearinghouse names and tokens, transaction logs, account
holders) was replaced with made-up seed data or left out. The deploy workflows read the AWS role from a secret.
I added the CI test workflow and the test step before the staging deploy for this public copy.

Licensed under the [MIT License](LICENSE).
