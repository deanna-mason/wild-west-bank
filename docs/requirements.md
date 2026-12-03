# Requirements Document: Wild West Bank, Inc.

_Author: Deanna Mason. Written before any code, at the start of the project. Some requirements changed during the build; the README lists what the shipped API does._

### Business Context:
This is a server for a bank. It will receive api calls from a credit card clearing house and respond with approval or denial of the user’s transaction. There are other banks, several clearing houses, some merchants and user accounts involved in the transactions.

The main goal of this product is to have accurate, clear, and quick responses to the requests made by the credit card clearing houses. It also will need to maintain accurate information about user accounts using safe, and reliable methods. Security of the accounts is also a primary concern.

---
### Problem Statement:
Users want to purchase an item at a merchant. In order to do so, the merchant must ask a credit card clearing house to verify the transaction. The clearing house will ask the bank if there are sufficient funds for them to process the transaction. This is the service we are performing for the clearing houses, the users and the merchants so that goods can be purchased.

---
### Scope:
Storing user accounts with balances, receiving requests and accepting or rejecting them accurately, and updating user accounts to reflect a new balance are all in scope of this project. Additionally, security, including watching for fraud, and verifying that the request is legitimate will be included in this project. We will not be concerned with interest rates, billing, deposits, monthly payments, paper checks or returns for user accounts.  

---
## Functional Requirements:
1. The application will receive an API call that includes a standardized formatting of these parameters from the credit card clearing house:
     - API key or token from clearing house
     - Full name
     - Billing address
     - Account Number
     - Expiration
     - CVV
     - Debit or Credit transaction
     - Merchant
2. The application will verify that the request is coming from a legitimate clearing house and their API key is in good standing.
3. The application will verify all incoming data and adjust for the correct data types, as needed.
4. The application will check that the account exists. If not, return a 504 code.
5. The application will store user accounts with these attributes:
      - Account number/Card number
      - Standing: frozen, closed, current, overdrawn
      - Full name of user
      - Billing address
      - Expiration date of card
      - CVV
      - Type of account: credit or debit
      - Balance
      - Credit limit
      - Available credit
6. For a debit transaction, the application will approve or deny the transaction based on whether the user has enough available funds to cover the transaction.
7. For a credit transaction, the application will approve or deny the transaction based on whether there is enough available credit to complete the transaction.
8. If approved, the application will debit or charge the account the transaction amount and return approval for the transaction to the clearing house.
9. If denied, the application will return a rejection for the transaction to the clearing house.
10. All transactions - either approved or denied - will be logged in the account of the user. These will include:
    - Transaction ID
    - Name of merchant
    - date/time of transaction
    - Account number
    - Transaction amount
    - Transaction outcome
11. Additionally, the application will have a feature to reset all accounts to initial amounts and clear the transaction history for all accounts.
12. The application will change the status of an account to frozen if: 
    - Transaction requests exceed 50 in one day.
    - A potential duplicate transaction request is made for the same account from the same merchant for the same amount on the same day.
13. The application will return the following ascii art as part of any api response:
```
      .~~~~`\~~\
     ;       ~~ \
     |           ;
 ,--------,______|---.
/          \-----`    \   
`.__________`-_______-'
```
(or at least a 🤠 emoji)

---
## Non-Functional Requirements:
1. Wild West Bank will be accessible 24 hours a day, 7 days a week.
2. All data will be encrypted while in transit.
3. A list of clearing houses that are approved vendors will be kept.
4. A list of accounts will be kept.
5. Accurate records of individual accounts and transactions will be kept.
6. Clearing Houses will need prior authorization to receive access to the API endpoint and an API key.
7. Data will be retained for 7 years or as long as the project requires.
8. API response time will be <500 ms for normal transactions.
9. The application will scale to handle 50 credit card clearing houses.
10. The application will maintain up to 200 bank accounts.



