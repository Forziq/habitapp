import { describe, expect, it } from "vitest";
import { readStatement } from "@/lib/statement";

const HEAD = "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance";
const revolut = (...rows: string[]) => readStatement([HEAD, ...rows].join("\n"), 4);
const line = (row: string) => revolut(row).rows[0];

describe("a Revolut statement", () => {
  it("becomes payments, on the day they were made", () => {
    expect(revolut(
      "CARD_PAYMENT,Current,2026-11-02 13:05:11,2026-11-03 09:00:00,Tesco,-23.40,0.00,EUR,COMPLETED,100.00",
      "TOPUP,Current,2026-11-05 08:00:00,2026-11-05 08:00:01,Payment from Print Shop Ltd,640.00,0.00,EUR,COMPLETED,740.00",
    )).toEqual({
      rows: [
        { row: 2, date: "2026-11-02", kind: "expense", amountMinor: 2340, currency: "EUR", note: "Tesco", list: null, category: null, profit: null, leftOut: null },
        { row: 3, date: "2026-11-05", kind: "income", amountMinor: 64000, currency: "EUR", note: "Payment from Print Shop Ltd", list: null, category: null, profit: null, leftOut: null },
      ],
      problems: [],
    });
  });

  it("counts a payment after midnight for the day before, as the app does", () => {
    expect(line("CARD_PAYMENT,Current,2026-11-08 01:30:00,2026-11-09 09:00:00,Taxi,-12.00,0.00,EUR,COMPLETED,1").date).toBe("2026-11-07");
    expect(line("CARD_PAYMENT,Current,2026-11-08 04:00:00,2026-11-09 09:00:00,Taxi,-12.00,0.00,EUR,COMPLETED,1").date).toBe("2026-11-08");
  });

  it("adds the fee to what was spent", () => {
    expect(line("ATM,Current,2026-11-08 12:00:00,2026-11-08 12:00:00,Cash,-50.00,1.50,EUR,COMPLETED,1").amountMinor).toBe(5150);
  });

  it.each([
    ["EXCHANGE,Current,2026-11-08 12:00:00,,Exchanged to USD,-50.00,0.00,EUR,COMPLETED,1", "own"],
    ["TOPUP,Current,2026-11-08 12:00:00,,Top-up by *1234,50.00,0.00,EUR,COMPLETED,1", "own"],
    ["TRANSFER,Current,2026-11-08 12:00:00,,To EUR Savings,-50.00,0.00,EUR,COMPLETED,1", "own"],
    ["TRANSFER,Savings,2026-11-08 12:00:00,,Deposit,50.00,0.00,EUR,COMPLETED,1", "own"],
    ["Transfer,Current,2026-11-08 12:00:00,,Pocket Withdrawal,50.00,0.00,EUR,COMPLETED,1", "own"],
    ["CARD_PAYMENT,Current,2026-11-08 12:00:00,,Shop,-50.00,0.00,EUR,REVERTED,", "unfinished"],
    ["CARD_PAYMENT,Current,2026-11-08 12:00:00,,Shop,-50.00,0.00,EUR,PENDING,", "unfinished"],
    ["CARD_PAYMENT,Current,2026-11-08 12:00:00,,Card check,0.00,0.00,EUR,COMPLETED,1", "zero"],
    ["CARD_PAYMENT,Current,2026-11-08 12:00:00,,Kaufland,-50.00,0.00,RON,COMPLETED,1", "currency"],
    ["TRANSFER,Current,2026-11-08 12:00:00,,To Sam Savage,-50.00,0.00,EUR,COMPLETED,1", null],
    ["CARD_PAYMENT,Current,2026-11-08 12:00:00,,Pocket Coffee Bar,-3.00,0.00,EUR,COMPLETED,1", null],
  ])("%s", (row, leftOut) => expect(line(row).leftOut).toBe(leftOut));

  it("names the rows it can't read and keeps the rest", () => {
    const { rows, problems } = revolut(
      "CARD_PAYMENT,Current,soon,,Shop,-5.00,0.00,EUR,COMPLETED,1",
      "CARD_PAYMENT,Current,2026-11-08 12:00:00,,Shop,five,0.00,EUR,COMPLETED,1",
      '"CARD_PAYMENT",Current,2026-11-08 12:00:00,,"Shop, the ""big"" one",-5.00,0.00,EUR,COMPLETED,1',
    );
    expect(problems).toEqual([{ row: 2, error: "The date can’t be read." }, { row: 3, error: "The amount can’t be read." }]);
    expect(rows).toMatchObject([{ row: 4, note: 'Shop, the "big" one' }]);
  });
});

describe("another bank's statement", () => {
  it("can have a column for each direction, and dates with the day first", () => {
    expect(readStatement("Date,Details,Debit,Credit,Balance\n03/11/2026,POS TESCO,23.40,,1\n13/11/2026,WAGES,,\"1,640.00\",2\n", 4).rows).toMatchObject([
      { date: "2026-11-03", kind: "expense", amountMinor: 2340, currency: "EUR", note: "POS TESCO" },
      { date: "2026-11-13", kind: "income", amountMinor: 164000 },
    ]);
  });

  it("can have the month first, semicolons, and the currency in a name", () => {
    expect(readStatement("Date;Payee;Amount (GBP)\n11/03/2026;Shop;-1,50\n11/23/2026;Shop;-2\n", 4).rows).toMatchObject([
      { date: "2026-11-03", currency: "GBP", amountMinor: 150 },
      { date: "2026-11-23", currency: "GBP", amountMinor: 200 },
    ]);
  });
});

it("says what to do with a file it can't use", () => {
  expect(() => readStatement("%PDF-1.7 …", 4)).toThrow("That’s a PDF");
  expect(() => readStatement("PK\u0003\u0004…", 4)).toThrow("Excel workbook");
  expect(() => readStatement("Name,Colour\nApple,Red", 4)).toThrow("doesn’t look like a bank statement");
  expect(() => readStatement(HEAD, 4)).toThrow("doesn’t look like a bank statement");
});
