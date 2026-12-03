# User stories

I tracked the work as 25 user stories, each labeled with a MoSCoW priority and a difficulty score in story
points. This list is copied from my final project report (a few typos fixed).

| # | Story | MoSCoW | Points |
|---|---|---|---|
| 1 | As a bank, I want to allow credit card clearinghouses to send requests to me on behalf of my customers so that they can pay for stuff. | Must | 8 |
| 2 | As a bank, I want to ensure that the CCH is authorized to call my API so that I don't give someone's money away. | Must | 5 |
| 3 | As a bank, I want to verify incoming data and adjust for correct data types so that the data can be sent to the database without issues. | Must | 3 |
| 4 | As a bank, I need to verify that the account exists so that I can make accurate assumptions with additional processes. | Must | 2 |
| 5 | As a bank, I need to be able to reject a transaction at any point in my process so that the CCH can have a quick and accurate response. | Must | 2 |
| 6 | As a bank, I need to store user accounts with specific information so that I can give my customers accurate information and not lose their money. | Must | 3 |
| 7 | As an API, I want to send something extra with my responses so that my customers (the CCHs) will feel happy when transacting with me. | Would | 2 |
| 8 | As a bank, I want to check whether the user has the required funds to process the transaction so that I can give accurate information to the CCH. | Must | 2 |
| 9 | As a bank, I need a way to tell the CCH that I approve or deny their transaction so that they can have an answer to their request. | Must | 2 |
| 10 | As a bank, I need to log all transactions and tag them with an ID so that I can have accurate records in case there are questions. | Should | 3 |
| 11 | As a bank, I need a way to flag fraudulent behavior and reject suspicious transactions so that I can protect my users' money. | Should | 5 |
| 12 | As a bank, I need to be able to reset the accounts to initial settings so that we can play our CCH/bank game multiple times. | Could | 3 |
| 13 | As a database, I will need to encrypt the data while in transit so that my transactions will be kept secure. | Must | 5 |
| 14 | As a database, I need to keep a list of approved vendors so that I will know which vendors are cleared to make requests. | Must | 3 |
| 15 | As an API, I need to keep my response time quick so that CCHs will be able to use my system reliably. | Must | 5 |
| 16 | As a bank, I need to be sure my systems are scaling correctly so that I can handle the needed number of accounts and CCH data. | Must | 2 |
| 17 | As a bank, I need to double check that all of my transactions are secure so that I can be a reliable source of information. | Should | 8 |
| 18 | As a bank, I need to make sure that a single transaction for an account completes before the next one gets approved so that I'm giving accurate information to the CCH about account funds. | Must | 5 |
| 19 | As a bank, I need to respond to audit requests so that the bank overseer can be confident in the robustness of my bank. | Must | 8 |
| 20 | As a server, I need to test that my code is giving accurate information to the CCH requests so that I can be a reliable source of information. | Must | 8 |
| 21 | As a bank, I need to simulate merchant calls so that I can be sure my code is running as intended. | Must | 13 |
| 22 | As a merchant, I need to interface with multiple banks so that I can let customers buy my products. | Must | 8 |
| 23 | As a bank, I need to log transaction data in a format that can be easily read and stored so that I can pass information to people who need it. | Must | 5 |
| 24 | As a bank, I need to create a report so that I can let stockholders know they can be confident in our bank. | Must | 5 |
| 25 | As a developer, I need to automate the process in GitHub so that I can deploy my code with a professional process. | Should | 13 |
