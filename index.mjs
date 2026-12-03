import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({});
const defaultDocClient = DynamoDBDocumentClient.from(client);

const TRANSACTION_PATHS = new Set([
  "/process_transaction", 
  "/transactions",
  "/processCardTransaction",
  "/handleTransaction", 
  "",
]);
const AUDIT_PATH = "/audit";
const TRANSACTION_TABLE_CANDIDATES = ["Transactions", "TransactionLogs"];
const ACCOUNT_TABLE_CANDIDATES = ["Accounts", "BankAccounts"];
const AUDIT_RETRY_DELAYS_MS = [2000, 4000, 8000];
const AUDIT_TOTAL_ATTEMPTS = 4;
const AUDIT_REQUEST_TIMEOUT_MS = 10000;
const AUDIT_SCAN_RETRY_DELAYS_MS = [150, 300, 600];

const MSG_APPROVED = "Approved.";
const MSG_INSUFFICIENT_FUNDS = "Declined - Insufficient Funds.";
const MSG_INTERNAL_ERROR = "Error - Clearinghouse not authorized.";
const MSG_INVALID_BANK_INFO = "Declined - Invalid Bank or Card Information.";

let docClient = defaultDocClient;
let fetchImpl = (...args) => fetch(...args);
let sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const __testables = {
  setDocClient(mockDocClient) {
    docClient = mockDocClient;
  },
  setFetchImpl(mockFetch) {
    fetchImpl = mockFetch;
  },
  setSleepImpl(mockSleep) {
    sleepImpl = mockSleep;
  },
  reset() {
    docClient = defaultDocClient;
    fetchImpl = (...args) => fetch(...args);
    sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  },
};

// Routes API Gateway requests to transaction or audit handlers.
export const handler = async (event = {}) => {
  const path = normalize_path(event);

  console.log("REQUEST", {
    path,
    method: event?.requestContext?.http?.method,
    sourceIp: event?.requestContext?.http?.sourceIp,
    userAgent: String(event?.requestContext?.http?.userAgent ?? "").slice(0, 120),
    origin: event?.headers?.origin ?? event?.headers?.Origin,
    hasBody: event?.body != null,
  });

  if (path_matches_route(path, AUDIT_PATH)) {
    return handleAudit(event);
  }

  if (!matches_any_transaction_path(path)) {
    return format_response(404, "Route not found.");
  }

  return handleProcessTransaction(event);
};

async function handleProcessTransaction(event) {
  const received_at = new Date().toISOString();
  const body = parse_request_body(event);
  if (!body) {
    await log_transaction({ received_at, status: "Error" });
    return format_response(400, MSG_INVALID_BANK_INFO);
  }

  const {
    cch_name,
    cch_token,
    account_holder_name,
    account_number,
    transaction_type,
    card_type,
    amount,
    cch_timestamp,
  } = body;

  if (
    !cch_name ||
    !cch_token ||
    !account_holder_name ||
    !account_number ||
    !transaction_type ||
    !card_type ||
    amount === undefined ||
    amount === null
  ) {
    await log_transaction({
      merchant_name: cch_name,
      account_number,
      card_holder_name: account_holder_name,
      amount,
      transaction_type,
      card_type,
      cch_timestamp,
      received_at,
      status: "Error",
    });
    return format_response(400, MSG_INVALID_BANK_INFO);
  }

  const isAuthorized = await authCCH(cch_name, cch_token);
  if (!isAuthorized) {
    await log_transaction({
      merchant_name: cch_name,
      account_number,
      card_holder_name: account_holder_name,
      amount,
      transaction_type,
      card_type,
      cch_timestamp,
      received_at,
      status: "Declined",
    });
    return format_response(401, MSG_INTERNAL_ERROR);
  }

  if (
    !(await validate_body(
      account_holder_name,
      account_number,
      transaction_type,
      card_type,
      amount
    ))
  ) {
    await log_transaction({
      merchant_name: cch_name,
      account_number,
      card_holder_name: account_holder_name,
      amount,
      transaction_type,
      card_type,
      cch_timestamp,
      received_at,
      status: "Declined",
    });
    return format_response(400, MSG_INVALID_BANK_INFO);
  }

  return process_transaction(
    account_holder_name,
    account_number,
    transaction_type,
    card_type,
    amount,
    cch_name,
    received_at,
    cch_timestamp
  );
}

function normalize_path(event) {
  return (
    event?.rawPath || event?.path || event?.requestContext?.http?.path || ""
  );
}

function matches_any_transaction_path(path) {
  for (const transactionPath of TRANSACTION_PATHS) {
    if (path_matches_route(path, transactionPath)) {
      return true;
    }
  }
  return false;
}

function path_matches_route(path, route) {
  if (!route) {
    return path === "" || path === "/";
  }

  const normalizedPath = normalize_route_path(path);
  const normalizedRoute = normalize_route_path(route);

  if (normalizedPath === normalizedRoute) {
    return true;
  }

  return normalizedPath.endsWith(normalizedRoute);
}

function normalize_route_path(path) {
  if (!path) {
    return "";
  }

  const withoutQuery = String(path).split("?")[0];
  const trimmed = withoutQuery.replace(/\/+$/, "");

  return trimmed || "/";
}

// Parses request body from API Gateway event.
function parse_request_body(event) {
  if (!event || event.body === undefined || event.body === null) {
    return null;
  }

  if (typeof event.body === "object") {
    return event.body;
  }

  if (typeof event.body !== "string") {
    return null;
  }

  try {
    return JSON.parse(event.body);
  } catch (err) {
    return null;
  }
}

function format_response(status, message, data = {}) {
  return {
    statusCode: status,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message,
      ...data,
    }),
  };
}

async function authCCH(cch_name, cch_token) {
  if (!cch_name || !cch_token) return false;

  try {
    const resp = await docClient.send(
      new GetCommand({
        TableName: "CCH",
        Key: { Name: cch_name, Token: cch_token },
      })
    );
    return !!resp.Item;
  } catch (err) {
    console.error("authCH error:", err);
    return false;
  }
}

async function validate_body(
  account_holder_name,
  account_number,
  transaction_type,
  card_type,
  amount
) {
  if (
    !account_holder_name ||
    !account_number ||
    !transaction_type ||
    !card_type ||
    amount === undefined ||
    amount === null
  ) {
    return false;
  }

  if (transaction_type !== "withdrawal" && transaction_type !== "deposit") {
    return false;
  }

  if (card_type !== "credit" && card_type !== "debit") {
    return false;
  }

  return validate_account_exists(account_holder_name, account_number);
}

async function validate_account_exists(account_holder_name, account_number) {
  try {
    const response = await docClient.send(
      new GetCommand({
        TableName: "BankAccounts",
        Key: {
          AccountHolderName: account_holder_name,
          AccountNumber: account_number,
        },
      })
    );

    if (!response.Item) {
      return false;
    }

    return (
      response.Item.AccountHolderName === account_holder_name &&
      response.Item.AccountNumber === account_number
    );
  } catch (err) {
    console.error("validate_account_exists error:", err);
    return false;
  }
}

async function process_transaction(
  account_holder_name,
  account_number,
  transaction_type,
  card_type,
  amount,
  merchant_name,
  received_at,
  cch_timestamp
) {
  try {
    const transaction_amount = parseFloat(amount);

    if (Number.isNaN(transaction_amount) || transaction_amount <= 0) {
      await log_transaction({
        merchant_name,
        account_number,
        card_holder_name: account_holder_name,
        amount,
        transaction_type,
        card_type,
        cch_timestamp,
        received_at,
        status: "Declined",
      });
      return format_response(400, MSG_INVALID_BANK_INFO);
    }

    if (!is_valid_transaction_type_and_card(transaction_type, card_type)) {
      await log_transaction({
        merchant_name,
        account_number,
        card_holder_name: account_holder_name,
        amount,
        transaction_type,
        card_type,
        cch_timestamp,
        received_at,
        status: "Declined",
      });
      return format_response(400, MSG_INVALID_BANK_INFO);
    }

    const updated = await apply_account_transaction(
      account_holder_name,
      account_number,
      transaction_type,
      card_type,
      transaction_amount
    );

    if (!updated.applied) {
      const logStatus = updated.reason === "internal_error" ? "Error" : "Declined";
      await log_transaction({
        merchant_name,
        account_number,
        card_holder_name: account_holder_name,
        amount,
        transaction_type,
        card_type,
        cch_timestamp,
        received_at,
        status: logStatus,
      });
      if (updated.reason === "insufficient_funds") {
        return format_response(400, MSG_INSUFFICIENT_FUNDS);
      }
      if (updated.reason === "internal_error") {
        return format_response(500, MSG_INTERNAL_ERROR);
      }
      return format_response(400, MSG_INVALID_BANK_INFO);
    }

    if (updated.newBalances == null) {
      await log_transaction({
        merchant_name,
        account_number,
        card_holder_name: account_holder_name,
        amount,
        transaction_type,
        card_type,
        cch_timestamp,
        received_at,
        status: "Error",
      });
      return format_response(500, MSG_INTERNAL_ERROR);
    }

    await log_transaction({
      merchant_name,
      account_number,
      card_holder_name: account_holder_name,
      amount,
      transaction_type,
      card_type,
      cch_timestamp,
      received_at,
      status: "Approved",
    });
    return format_response(200, MSG_APPROVED);
  } catch (err) {
    console.error("process_transaction error:", err);
    await log_transaction({
      merchant_name,
      account_number,
      card_holder_name: account_holder_name,
      amount,
      transaction_type,
      card_type,
      cch_timestamp,
      received_at,
      status: "Error",
    });
    return format_response(500, MSG_INTERNAL_ERROR);
  }
}

function is_valid_transaction_type_and_card(transaction_type, card_type) {
  const validTransactionType =
    transaction_type === "withdrawal" || transaction_type === "deposit";
  const validCardType = card_type === "credit" || card_type === "debit";
  return validTransactionType && validCardType;
}

// Single atomic write per transaction path.
async function apply_account_transaction(
  account_holder_name,
  account_number,
  transaction_type,
  card_type,
  transaction_amount
) {
  const key = {
    AccountHolderName: account_holder_name,
    AccountNumber: account_number,
  };

  let updateExpression = "";
  let conditionExpression = "";
  const expressionAttributeValues = { ":amount": transaction_amount };

  if (transaction_type === "withdrawal" && card_type === "debit") {
    updateExpression =
      "SET CheckingAccountBalance = CheckingAccountBalance - :amount";
    conditionExpression =
      "attribute_exists(AccountHolderName) AND attribute_exists(AccountNumber) AND CheckingAccountBalance >= :amount";
  } else if (transaction_type === "withdrawal" && card_type === "credit") {
    // DynamoDB does not allow arithmetic in ConditionExpression, so we read
    // the account first to compute the maximum allowable CreditUsed value.
    const acct = await docClient.send(
      new GetCommand({ TableName: "BankAccounts", Key: key })
    );
    if (!acct.Item) {
      return { applied: false, reason: "account_not_found", message: "Account not found." };
    }
    const creditLimit = parseFloat(acct.Item.CreditLimit ?? 0);
    const maxAllowedCreditUsed = creditLimit - transaction_amount;

    updateExpression = "SET CreditUsed = CreditUsed + :amount";
    conditionExpression =
      "attribute_exists(AccountHolderName) AND attribute_exists(AccountNumber) AND CreditUsed <= :maxCreditUsed";
    expressionAttributeValues[":maxCreditUsed"] = maxAllowedCreditUsed;
  } else if (transaction_type === "deposit" && card_type === "debit") {
    updateExpression =
      "SET CheckingAccountBalance = CheckingAccountBalance + :amount";
    conditionExpression =
      "attribute_exists(AccountHolderName) AND attribute_exists(AccountNumber)";
  } else if (transaction_type === "deposit" && card_type === "credit") {
    updateExpression = "SET CreditUsed = if_not_exists(CreditUsed, :zero) - :amount";
    conditionExpression =
      "attribute_exists(AccountHolderName) AND attribute_exists(AccountNumber)";
    expressionAttributeValues[":zero"] = 0;
  } else {
    return { applied: false, reason: "invalid_input", message: "Invalid transaction type or card type." };
  }

  try {
    const result = await docClient.send(
      new UpdateCommand({
        TableName: "BankAccounts",
        Key: key,
        UpdateExpression: updateExpression,
        ConditionExpression: conditionExpression,
        ExpressionAttributeValues: expressionAttributeValues,
        ReturnValues: "ALL_NEW",
      })
    );

    return {
      applied: true,
      newBalances: {
        checkingAccountBalance: parseFloat(
          result.Attributes?.CheckingAccountBalance ?? 0
        ),
        creditUsed: Math.max(0, parseFloat(result.Attributes?.CreditUsed ?? 0)),
      },
    };
  } catch (err) {
    if (err?.name === "ConditionalCheckFailedException") {
      if (transaction_type === "withdrawal" && card_type === "debit") {
        return {
          applied: false,
          reason: "insufficient_funds",
          message: "Insufficient funds in checking account for withdrawal.",
        };
      }
      if (transaction_type === "withdrawal" && card_type === "credit") {
        return {
          applied: false,
          reason: "insufficient_funds",
          message: "Credit limit exceeded for this withdrawal.",
        };
      }
      return {
        applied: false,
        reason: "account_not_found",
        message: "Account not found or transaction could not be applied.",
      };
    }

    console.error("apply_account_transaction error:", err);
    return {
      applied: false,
      reason: "internal_error",
      message: "An internal error occurred while updating account balances.",
    };
  }
}

async function log_transaction({
  merchant_name,
  account_number,
  card_holder_name,
  amount,
  transaction_type,
  card_type,
  cch_timestamp,
  received_at,
  status,
}) {
  const item = {
    MerchantName: merchant_name ?? "UNKNOWN",
    ReceivedAt: received_at,
    Status: status,
  };
  if (account_number != null)
    item.AccountNumber = `******${String(account_number).slice(-4)}`;
  if (card_holder_name != null) item.CardHolderName = card_holder_name;
  if (amount != null) {
    const parsed = parseFloat(amount);
    item.Amount = !Number.isNaN(parsed) ? parsed : String(amount);
  }
  if (transaction_type != null) item.TransactionType = transaction_type;
  if (card_type != null) item.CardType = card_type;
  if (cch_timestamp != null) item.CCHTimestamp = cch_timestamp;

  try {
    await docClient.send(
      new PutCommand({
        TableName: "TransactionLogs",
        Item: item,
      })
    );
  } catch (err) {
    console.error("log_transaction error:", err);
  }
}

async function handleAudit(event) {
  const body = parse_request_body(event);
  if (!body) {
    return format_response(400, "Missing or invalid request body.");
  }

  const auditUrl = body.url;
  if (!auditUrl || typeof auditUrl !== "string") {
    return format_response(400, "url is required for /audit.");
  }

  if (!is_valid_url(auditUrl)) {
    return format_response(400, "url must be a valid URL.");
  }

  const filters = {
    from_timestamp: body.from_timestamp,
    to_timestamp: body.to_timestamp,
    merchant_name: body.merchant_name,
    status: body.status,
    account_last4: body.account_last4,
  };
  const maxItems = normalize_max_items(body.max_items);

  const txResult = await get_audit_transactions(filters, maxItems);
  if (!txResult.ok) {
    console.error("handleAudit transaction query error:", txResult.error);
    return format_response(500, "Could not retrieve transactions for audit.");
  }

  const accountsResult = await get_audit_accounts(txResult.records, maxItems);
  if (!accountsResult.ok) {
    console.error("handleAudit accounts query error:", accountsResult.error);
    return format_response(500, "Could not retrieve accounts for audit.");
  }

  const payload = build_audit_payload({
    sourcePath: normalize_path(event),
    filters,
    transactions: txResult.records,
    accounts: accountsResult.records,
  });

  const postResult = await post_audit_payload_with_retry(auditUrl, payload);
  if (!postResult.ok) {
    const statusCode = postResult.finalCategory === "timeout" ? 504 : 502;
    return format_response(statusCode, "Failed to send audit report.", {
      attempts: postResult.attempts,
      retry_delays_ms: AUDIT_RETRY_DELAYS_MS,
      final_error: postResult.finalError,
    });
  }

  return format_response(200, "Audit report sent successfully.", {
    attempts: postResult.attempts,
    destination: auditUrl,
    transaction_count: payload.transaction_count,
    account_count: payload.accounts.length,
  });
}

async function get_audit_transactions(filters, maxItems) {
  let lastError = null;

  for (const tableName of TRANSACTION_TABLE_CANDIDATES) {
    try {
      const rows = await scan_table(tableName, Math.max(maxItems, 50), 20);
      const filtered = rows
        .filter((row) => transaction_matches_filters(row, filters))
        .slice(0, maxItems);

      return { ok: true, tableName, records: filtered };
    } catch (err) {
      lastError = err;
    }
  }

  return {
    ok: false,
    error: lastError || new Error("No transaction table available"),
  };
}

async function get_audit_accounts(transactions, maxItems) {
  if (!transactions.length) {
    return { ok: true, records: [] };
  }

  const wanted = new Set(
    transactions
      .map((row) => {
        const holder = row.CardHolderName || "";
        const last4 = extract_last4(row.AccountNumber);
        return holder && last4 ? `${holder}::${last4}` : null;
      })
      .filter(Boolean)
  );

  if (!wanted.size) {
    return { ok: true, records: [] };
  }

  let lastError = null;
  for (const tableName of ACCOUNT_TABLE_CANDIDATES) {
    try {
      const rows = await scan_table(tableName, Math.max(maxItems, 50), 20);
      const filtered = rows
        .filter((row) => {
          const holder = row.AccountHolderName || row.CardHolderName || "";
          const last4 = extract_last4(row.AccountNumber);
          return wanted.has(`${holder}::${last4}`);
        })
        .slice(0, maxItems);

      return { ok: true, tableName, records: filtered };
    } catch (err) {
      lastError = err;
    }
  }

  return {
    ok: false,
    error: lastError || new Error("No accounts table available"),
  };
}

function build_audit_payload({ sourcePath, filters, transactions, accounts }) {
  return {
    report_generated_at: new Date().toISOString(),
    source_path: sourcePath,
    filters_applied: filters,
    retry_policy: {
      total_attempts: AUDIT_TOTAL_ATTEMPTS,
      retry_delays_ms: AUDIT_RETRY_DELAYS_MS,
    },
    transaction_count: transactions.length,
    transactions,
    accounts,
  };
}

async function post_audit_payload_with_retry(url, payload) {
  let finalError = "Unknown upstream failure";
  let finalCategory = "upstream";

  for (let attempt = 1; attempt <= AUDIT_TOTAL_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch_with_timeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        AUDIT_REQUEST_TIMEOUT_MS
      );

      const responseText = await safe_response_text(response);
      console.log("AUDIT_POST_ATTEMPT", {
        attempt,
        url,
        status: response.status,
        ok: response.ok,
        response_preview: responseText.slice(0, 250),
      });

      if (response.ok) {
        return { ok: true, attempts: attempt };
      }

      finalError = `HTTP ${response.status}`;
      finalCategory = response.status >= 500 ? "upstream" : "client";
      if (!is_retryable_http_status(response.status) || attempt === AUDIT_TOTAL_ATTEMPTS) {
        return { ok: false, attempts: attempt, finalError, finalCategory };
      }
    } catch (err) {
      finalError = err?.message || "Network failure";
      finalCategory = err?.name === "AbortError" ? "timeout" : "network";
      console.log("AUDIT_POST_ATTEMPT", {
        attempt,
        url,
        error_name: err?.name,
        error_message: finalError,
      });

      if (attempt === AUDIT_TOTAL_ATTEMPTS) {
        return { ok: false, attempts: attempt, finalError, finalCategory };
      }
    }

    await sleep(AUDIT_RETRY_DELAYS_MS[attempt - 1]);
  }

  return {
    ok: false,
    attempts: AUDIT_TOTAL_ATTEMPTS,
    finalError,
    finalCategory,
  };
}

async function fetch_with_timeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function safe_response_text(response) {
  try {
    return await response.text();
  } catch (err) {
    return "[unable to read response text]";
  }
}

function is_retryable_http_status(status) {
  return status >= 500;
}

async function scan_table(tableName, pageLimit, maxPages) {
  let exclusiveStartKey;
  const items = [];

  for (let page = 0; page < maxPages; page += 1) {
    const response = await scan_page_with_retry({
      tableName,
      exclusiveStartKey,
      pageLimit,
    });

    if (Array.isArray(response.Items)) {
      items.push(...response.Items);
    }

    if (!response.LastEvaluatedKey) {
      break;
    }
    exclusiveStartKey = response.LastEvaluatedKey;
  }

  return items;
}

async function scan_page_with_retry({ tableName, exclusiveStartKey, pageLimit }) {
  const maxAttempts = AUDIT_SCAN_RETRY_DELAYS_MS.length + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await docClient.send(
        new ScanCommand({
          TableName: tableName,
          ExclusiveStartKey: exclusiveStartKey,
          Limit: pageLimit,
        })
      );
    } catch (err) {
      if (!is_retryable_dynamodb_scan_error(err) || attempt === maxAttempts) {
        throw err;
      }

      console.log("AUDIT_SCAN_RETRY", {
        tableName,
        attempt,
        error_name: err?.name,
        error_message: err?.message,
      });

      await sleep(AUDIT_SCAN_RETRY_DELAYS_MS[attempt - 1]);
    }
  }

  throw new Error("scan retry loop exited unexpectedly");
}

function is_retryable_dynamodb_scan_error(err) {
  const retryableNames = new Set([
    "ProvisionedThroughputExceededException",
    "ThrottlingException",
    "RequestLimitExceeded",
    "ServiceUnavailable",
    "InternalServerError",
    "TimeoutError",
  ]);

  return retryableNames.has(err?.name) || err?.$retryable?.throttling === true;
}

function transaction_matches_filters(row, filters) {
  if (filters.merchant_name && row.MerchantName !== filters.merchant_name) {
    return false;
  }
  if (filters.status && row.Status !== filters.status) {
    return false;
  }
  if (
    filters.account_last4 &&
    extract_last4(row.AccountNumber) !== String(filters.account_last4)
  ) {
    return false;
  }
  if (filters.from_timestamp || filters.to_timestamp) {
    const receivedAtMillis = Date.parse(row.ReceivedAt || "");
    if (Number.isNaN(receivedAtMillis)) {
      return false;
    }
    if (filters.from_timestamp) {
      const fromMillis = Date.parse(filters.from_timestamp);
      if (!Number.isNaN(fromMillis) && receivedAtMillis < fromMillis) {
        return false;
      }
    }
    if (filters.to_timestamp) {
      const toMillis = Date.parse(filters.to_timestamp);
      if (!Number.isNaN(toMillis) && receivedAtMillis > toMillis) {
        return false;
      }
    }
  }
  return true;
}

function extract_last4(accountNumber) {
  if (accountNumber == null) {
    return "";
  }
  return String(accountNumber).replace(/\D/g, "").slice(-4);
}

function normalize_max_items(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 100;
  }
  return Math.min(parsed, 500);
}

function is_valid_url(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (err) {
    return false;
  }
}

async function sleep(ms) {
  await sleepImpl(ms);
}
