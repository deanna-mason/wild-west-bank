import { test } from "node:test";
import assert from "node:assert/strict";
import { handler, __testables } from "../index.mjs";

const VALID_CCH = { Name: "sample_cch", Token: "test-token-not-real" };
const VALID_ACCOUNT = {
  AccountHolderName: "Pecos Bill",
  AccountNumber: "1234567890",
  CheckingAccountBalance: 5000,
  CreditUsed: 100,
  CreditLimit: 2000,
  AccountStatus: "true",
};

function mockDocClient({
  cchItem = VALID_CCH,
  accountItem = VALID_ACCOUNT,
  updateResultAttributes = null,
  updateError = null,
} = {}) {
  return {
    send: async (cmd) => {
      const ctor = cmd.constructor.name;
      if (ctor === "GetCommand") {
        if (cmd.input.TableName === "CCH") return { Item: cchItem };
        if (cmd.input.TableName === "BankAccounts") return { Item: accountItem };
        return { Item: null };
      }
      if (ctor === "UpdateCommand") {
        if (updateError) throw updateError;
        return {
          Attributes: updateResultAttributes ?? {
            CheckingAccountBalance: 4000,
            CreditUsed: 100,
          },
        };
      }
      if (ctor === "PutCommand") return {};
      return {};
    },
  };
}

function event(body) {
  return {
    rawPath: "/",
    requestContext: { http: { method: "POST" } },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

function messageFromResponse(response) {
  return JSON.parse(response.body).message;
}

test.afterEach(() => {
  __testables.reset();
});

test("approved transaction returns exactly 'Approved.'", async () => {
  __testables.setDocClient(mockDocClient());
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "100",
    })
  );
  assert.equal(res.statusCode, 200);
  assert.equal(messageFromResponse(res), "Approved.");
});

test("insufficient checking funds returns 'Declined - Insufficient Funds.'", async () => {
  const conditionErr = new Error("condition failed");
  conditionErr.name = "ConditionalCheckFailedException";
  __testables.setDocClient(mockDocClient({ updateError: conditionErr }));
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "999999",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(messageFromResponse(res), "Declined - Insufficient Funds.");
});

test("credit limit exceeded returns 'Declined - Insufficient Funds.'", async () => {
  const conditionErr = new Error("condition failed");
  conditionErr.name = "ConditionalCheckFailedException";
  __testables.setDocClient(mockDocClient({ updateError: conditionErr }));
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "credit",
      amount: "999999",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(messageFromResponse(res), "Declined - Insufficient Funds.");
});

test("unknown CCH token returns 'Error - Clearinghouse not authorized.'", async () => {
  __testables.setDocClient(mockDocClient({ cchItem: null }));
  const res = await handler(
    event({
      cch_name: "unknown_cch",
      cch_token: "bad_token",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "50",
    })
  );
  assert.equal(res.statusCode, 401);
  assert.equal(messageFromResponse(res), "Error - Clearinghouse not authorized.");
});

test("missing body returns 'Declined - Invalid Bank or Card Information.'", async () => {
  __testables.setDocClient(mockDocClient());
  const res = await handler({ rawPath: "/", requestContext: { http: { method: "POST" } } });
  assert.equal(res.statusCode, 400);
  assert.equal(
    messageFromResponse(res),
    "Declined - Invalid Bank or Card Information."
  );
});

test("missing required field returns 'Declined - Invalid Bank or Card Information.'", async () => {
  __testables.setDocClient(mockDocClient());
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      // account_holder_name missing
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "100",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(
    messageFromResponse(res),
    "Declined - Invalid Bank or Card Information."
  );
});

test("account not found returns 'Declined - Invalid Bank or Card Information.'", async () => {
  __testables.setDocClient(mockDocClient({ accountItem: null }));
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Nobody Real",
      account_number: "0000000000",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "10",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(
    messageFromResponse(res),
    "Declined - Invalid Bank or Card Information."
  );
});

test("bad card_type returns 'Declined - Invalid Bank or Card Information.'", async () => {
  __testables.setDocClient(mockDocClient());
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "gift",
      amount: "50",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(
    messageFromResponse(res),
    "Declined - Invalid Bank or Card Information."
  );
});

test("zero amount returns 'Declined - Invalid Bank or Card Information.'", async () => {
  __testables.setDocClient(mockDocClient());
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "0",
    })
  );
  assert.equal(res.statusCode, 400);
  assert.equal(
    messageFromResponse(res),
    "Declined - Invalid Bank or Card Information."
  );
});

test("unexpected update error returns 'Error - Clearinghouse not authorized.'", async () => {
  __testables.setDocClient(
    mockDocClient({ updateError: new Error("dynamo is on fire") })
  );
  const res = await handler(
    event({
      cch_name: "sample_cch",
      cch_token: "test-token-not-real",
      account_holder_name: "Pecos Bill",
      account_number: "1234567890",
      transaction_type: "withdrawal",
      card_type: "debit",
      amount: "10",
    })
  );
  assert.equal(res.statusCode, 500);
  assert.equal(
    messageFromResponse(res),
    "Error - Clearinghouse not authorized."
  );
});
