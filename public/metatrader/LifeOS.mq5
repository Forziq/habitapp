//+------------------------------------------------------------------+
//| LifeOS.mq5                                                       |
//| Sends closed trades to the Life OS trading journal.              |
//|                                                                  |
//| It only reads the account's history: there is no trading         |
//| function in this file. Tools > Options > Expert Advisors must    |
//| allow WebRequest for the address in JournalAddress.              |
//+------------------------------------------------------------------+
#property copyright "Life OS"
#property version   "1.00"
#property description "Sends closed trades to your Life OS trading journal. It never trades."

input string JournalAddress  = "https://habit.egorgrigorciuc.dev"; // Journal address
input string JournalToken    = "";                                 // Token (Settings > Trading in Life OS)
input int    LookBackDays    = 7;                                  // Days to look back when it starts
input bool   DemoCountsAsLive = false;                             // Send a demo server's trades (some prop firms)

#define CHECK_SECONDS   15
#define RESEND_SECONDS  600
#define BATCH           20
#define TIMEOUT_MS      10000

ulong    g_sent[];
bool     g_changed = true;
datetime g_last    = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(JournalToken) == 0)
     {
      Alert("Life OS: paste the token from Settings > Trading into JournalToken.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(!EventSetTimer(CHECK_SECONDS))
      return(INIT_FAILED);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

//--- Something was traded: the next timer tick sends it.
void OnTrade()
  {
   g_changed = true;
  }

void OnTimer()
  {
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
      return;
   if(!g_changed && TimeLocal() - g_last < RESEND_SECONDS)
      return;
   g_last = TimeLocal();
   if(SendClosedTrades())
      g_changed = false;
  }

//+------------------------------------------------------------------+
bool WasSent(const ulong position)
  {
   for(int i = ArraySize(g_sent) - 1; i >= 0; i--)
      if(g_sent[i] == position)
         return(true);
   return(false);
  }

void Remember(ulong &positions[])
  {
   int had = ArraySize(g_sent);
   int add = ArraySize(positions);
   ArrayResize(g_sent, had + add, 256);
   for(int i = 0; i < add; i++)
      g_sent[had + i] = positions[i];
  }

//--- Positions with an exit in the period that haven't been sent yet.
int FindClosed(ulong &positions[])
  {
   ArrayResize(positions, 0);
   datetime now = TimeTradeServer();
   if(!HistorySelect(now - LookBackDays * 86400, now + 86400))
      return(0);
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         continue;
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY)
         continue;
      ulong position = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(position == 0 || WasSent(position))
         continue;
      bool listed = false;
      for(int j = ArraySize(positions) - 1; j >= 0 && !listed; j--)
         listed = (positions[j] == position);
      if(listed)
         continue;
      int size = ArraySize(positions);
      ArrayResize(positions, size + 1, 64);
      positions[size] = position;
     }
   return(ArraySize(positions));
  }

string Quoted(string text)
  {
   StringReplace(text, "\\", "\\\\");
   StringReplace(text, "\"", "\\\"");
   return("\"" + text + "\"");
  }

string Price(const double value)
  {
   return(value > 0 ? Quoted(DoubleToString(value, 8)) : "null");
  }

//--- One position as JSON. Empty while part of it is still open, or when it was turned round (netting accounts).
string PositionJson(const ulong position)
  {
   if(!HistorySelectByPosition(position))
      return("");
   double in_volume = 0, out_volume = 0, in_value = 0, out_value = 0;
   double profit = 0, costs = 0, stop = 0, target = 0, last_target = 0;
   long   opened = 0, closed = 0;
   string symbol = "", side = "";

   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         return("");
      long   type   = HistoryDealGetInteger(deal, DEAL_TYPE);
      long   entry  = HistoryDealGetInteger(deal, DEAL_ENTRY);
      long   time   = HistoryDealGetInteger(deal, DEAL_TIME_MSC);
      double volume = HistoryDealGetDouble(deal, DEAL_VOLUME);
      double price  = HistoryDealGetDouble(deal, DEAL_PRICE);

      profit += HistoryDealGetDouble(deal, DEAL_PROFIT);
      costs  -= HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_SWAP) + HistoryDealGetDouble(deal, DEAL_FEE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL)
         continue;
      if(entry == DEAL_ENTRY_INOUT)
         return("");
      if(entry == DEAL_ENTRY_IN)
        {
         if(side == "")
           {
            side   = (type == DEAL_TYPE_BUY) ? "buy" : "sell";
            symbol = HistoryDealGetString(deal, DEAL_SYMBOL);
            opened = time;
           }
         //--- The stop he went in with: R is measured from it, wherever it was moved later.
         if(stop == 0)
            stop = HistoryDealGetDouble(deal, DEAL_SL);
         if(target == 0)
            target = HistoryDealGetDouble(deal, DEAL_TP);
         in_volume += volume;
         in_value  += volume * price;
        }
      else
        {
         last_target = HistoryDealGetDouble(deal, DEAL_TP);
         out_volume += volume;
         out_value  += volume * price;
         if(time > closed)
            closed = time;
        }
     }
   if(side == "" || in_volume <= 0 || MathAbs(in_volume - out_volume) > 0.0000001)
      return("");
   if(target == 0)
      target = last_target;

   return(StringFormat("{\"position\":\"%I64u\",\"symbol\":%s,\"side\":\"%s\",\"volume\":%s,\"openTime\":%I64d,\"closeTime\":%I64d,\"openPrice\":%s,\"closePrice\":%s,\"stop\":%s,\"target\":%s,\"profit\":\"%s\",\"costs\":\"%s\"}",
                       position, Quoted(symbol), side, Price(in_volume), opened, closed,
                       Price(in_value / in_volume), Price(out_value / out_volume), Price(stop), Price(target),
                       DoubleToString(profit, 2), DoubleToString(costs, 2)));
  }

string AccountMode()
  {
   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode == ACCOUNT_TRADE_MODE_REAL || DemoCountsAsLive)
      return("real");
   return(mode == ACCOUNT_TRADE_MODE_CONTEST ? "contest" : "demo");
  }

//--- True when everything there was to send has arrived.
bool SendClosedTrades()
  {
   ulong positions[];
   int found = FindClosed(positions);
   ulong batch[];
   string list = "";
   for(int i = 0; i < found; i++)
     {
      string json = PositionJson(positions[i]);
      if(json != "")
        {
         int size = ArraySize(batch);
         ArrayResize(batch, size + 1, BATCH);
         batch[size] = positions[i];
         list += (list == "" ? "" : ",") + json;
        }
      if(ArraySize(batch) == BATCH || (i == found - 1 && ArraySize(batch) > 0))
        {
         if(!Post(list))
            return(false);
         Remember(batch);
         ArrayResize(batch, 0);
         list = "";
        }
     }
   //--- Nothing new: an empty one says that it's there.
   return(found > 0 || Post(""));
  }

bool Post(const string trades)
  {
   //--- Minutes the server's clock is ahead of UTC, to the quarter of an hour.
   int offset = (int)MathRound((double)(TimeTradeServer() - TimeGMT()) / 900.0) * 15;
   string account = StringFormat("{\"login\":\"%I64d\",\"server\":%s,\"currency\":%s,\"mode\":\"%s\"}",
                                 AccountInfoInteger(ACCOUNT_LOGIN), Quoted(AccountInfoString(ACCOUNT_SERVER)),
                                 Quoted(AccountInfoString(ACCOUNT_CURRENCY)), AccountMode());
   string body = "{\"account\":" + account + ",\"offsetMinutes\":" + IntegerToString(offset) + ",\"trades\":[" + trades + "]}";
   char data[], result[];
   int copied = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(copied > 0)
      ArrayResize(data, copied - 1); // without the zero at its end
   string answer_headers;
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + JournalToken + "\r\n";
   ResetLastError();
   int status = WebRequest("POST", JournalAddress + "/api/mt5/trades", headers, TIMEOUT_MS, data, result, answer_headers);
   string answer = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(status == 200)
     {
      if(StringFind(answer, "\"skipped\":\"demo\"") >= 0)
         Comment("Life OS: this is a demo account, so its trades are left out.");
      else
         Comment("Life OS: connected, last contact " + TimeToString(TimeLocal(), TIME_MINUTES));
      return(true);
     }
   if(status == -1)
      Comment(StringFormat("Life OS: can't reach the journal (error %d). Allow %s in Tools > Options > Expert Advisors.", GetLastError(), JournalAddress));
   else if(status == 401)
      Comment("Life OS: the token doesn't work. Make a new one in Settings > Trading.");
   else
      Comment(StringFormat("Life OS: the journal answered %d. It tries again.", status));
   Print("Life OS: ", status, " ", answer);
   return(false);
  }
//+------------------------------------------------------------------+
