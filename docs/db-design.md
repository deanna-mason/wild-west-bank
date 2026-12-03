# Database Design (DynamoDB)

_This is the design I wrote before building. The shipped tables differ in a few places:_

- _The clearinghouse table is named `CCH`, keyed by `Name` (partition) and `Token` (sort)._
- _`TransactionLogs` is keyed by `MerchantName` (partition) and `ReceivedAt` (sort), and stores the masked account number (`******1234`), holder name, amount, transaction type, card type, status and the clearinghouse's own timestamp._
- _`BankAccounts` matches the design below. `BankAccounts.csv` in the repo root is fake seed data in this shape._

# Data Organization:

## Clearinghouse Table - Keeps track of clearinghouse profiles.

- Partition Key: ClearinghouseName (String) 

- Sort Key: ClearinghouseToken (String)

### Rationale:
> A plain-text token will be generated and given manually to the clearing house upfront. Then they can use it to authorize transactions with the bank.


<br>

## BankAccounts Table - Tracks data and status of all accounts.

- Partition Key: AccountHolderName (String)

- Sort Key: AccountNumber (String) 

- StartingBalance: Amount of initial balance (Number)

- CheckingAccountBalance: Amount in checking account if they have a debit card. (Number)

- CreditUsed: Amount on credit card if they have a credit card. (Number)

- CreditLimit: Amount of credit limit if they have a credit card. (Number)

- AccountStatus: Is the account in good standing? (Boolean)


### Rationale:
> The partition and sort keys will help me find the account quickly when requests are made. Having the starting balance listed in each account will help me to reset accounts quickly, as needed. If there is a debit transaction requested, the current checking balance and account status will be used to determine eligibility. If a credit transaction is requested, the credit limit, current amount owed and account status will be used to determine eligibility. If a debit card user requests a credit transaction, and they only have a debit account with the bank, the current balance will be copied to the credit limit and the amount owed will be set to zero to determine eligibility. If the account status is false, meaning not current, over the limit, or flagged for fraud, no requests will be approved until that has been handled.


<br>

## TransactionLogs Table - Keeps a record of all transactions made with the bank.

- Partition Key: TransactionID (String)

- Sort Key: CreditCardNumber (String)

- Timestamp: The date and time the request was initiated. (Date)

- AmountRequested: The amount requested in the transaction. (Number)

- Result: What was the result of the transaction? Ex: approved, denied, disconnected (String)

- Notes: A field to hold any additional information related to this transaction that the CCH may have provided. (String)

 
### Rationale:
> A unique transaction id will help me sort and search logs. Having the credit card number attached as a key will help me narrow it down to a specific account. A timestamp will help me flag fraudulent transactions if there are too many in a row for the same account. It will also help determine cause of any potential issues because I will be able to line up the order of events. Amount requested helps see any obvious mistakes or problems quickly. Logging the result will help me sort for denied or flagged transactions and make decisions for the account status based on that. The notes section provides a way to preserve any additional information that the CCH sends in case they have sent over something that would be helpful to untangle any miscommunication.

