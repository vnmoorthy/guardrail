# Competitor analysis

Read on 20 Dec 2026, between 7:05 and 7:15 PM PST (03:05 to 03:15 UTC on 21 Dec). Every fact below comes from a page I opened in that window. Each source link sits next to the claim it supports.

## The short answer

In every source I could open, the alternatives control **who** pays, **how much** and **where**, or whether an agent may buy at all. None of them describes reading the terms of one purchase (auto renewal, a trial that turns into a charge, lock-in, cancellation, added fees) and judging them before payment. Guardrail does that step. It does not replace any of these products. It sits in front of them.

The closest thing is the Agentic Commerce Protocol behind ChatGPT checkout. Its checkout data can carry links to the merchant's terms of use and return policy ([ACP checkout RFC](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/rfcs/rfc.agentic_checkout.md)). The spec passes the link. Nothing I read in it judges what the terms say. That is also the biggest threat: the plumbing for a built-in terms check already exists.

## How this was checked, and what is missing

This cloud session's network blocks most vendor websites. I could open GitHub source files, the npm registry and Anthropic's help center, so every source here is one of those. The pages I could not open are listed at the end, by name only and with no claims. Their products are left out of the analysis, including the whole subscription manager group. I checked every quote below word for word against the page it came from. Treat the gaps as unknown. Do not read them as "they don't do it".

## The alternatives

### 1. Agentic Commerce Protocol (ACP): OpenAI and Stripe, used by ChatGPT

- What it does: "an interaction model and open standard for connecting buyers, their AI agents, and businesses to complete purchases". It is "maintained by OpenAI and Stripe and is currently in beta" ([ACP README](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/README.md)).
- ChatGPT uses it. The checkout RFC defines the API "that ChatGPT calls to create, update, retrieve, complete, and cancel checkout sessions" ([ACP checkout RFC](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/rfcs/rfc.agentic_checkout.md)).
- Who it is for: businesses ("Reach more customers"), AI agents and payment providers ([ACP README](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/README.md)).
- Price: not stated in the sources I read.
- Checks the terms before paying? Not stated in the sources I read. A checkout session can carry a link of `type` `terms_of_use`, `privacy_policy` or `return_policy` ([ACP checkout RFC](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/rfcs/rfc.agentic_checkout.md)). That is a pointer to the terms, not a judgement of them.

### 2. Agent Payments Protocol (AP2)

- What it does: the repository holds "code samples and demos of the Agent Payments Protocol" ([AP2 README](https://raw.githubusercontent.com/google-agentic-commerce/AP2/main/README.md)). The shopping agent "presents the final cart and applicable payment method to the user in a trusted surface and the user can approve it via an authentication process". The approval creates a signed "Checkout Mandate" that "contains the explicit goods being purchased" ([AP2 overview](https://raw.githubusercontent.com/google-agentic-commerce/AP2/main/docs/overview.md)).
- When the user is not present: "The Agent must repeat back to the User what they think they are expected to purchase", and the user must approve it ([AP2 overview](https://raw.githubusercontent.com/google-agentic-commerce/AP2/main/docs/overview.md)).
- Who it is for: teams building shopping agents, and the merchants and payment providers they deal with. That is my reading of the roles in the overview.
- Price: not stated in the sources I read.
- Checks the terms before paying? Not stated in the sources I read. It proves what the user approved (the goods). It does not say how the user learns what the terms are. Its overview expects agents to handle "routine purchases and subscription management" ([AP2 overview](https://raw.githubusercontent.com/google-agentic-commerce/AP2/main/docs/overview.md)).

### 3. Universal Commerce Protocol (UCP)

- What it does: "An open standard enabling interoperability between various commerce entities". One of its goals is to "Facilitate secure checkout sessions, with or without human intervention" ([UCP README](https://raw.githubusercontent.com/Universal-Commerce-Protocol/ucp/main/README.md)).
- Who it is for: "platforms (like AI agents and apps), businesses, Payment Service Providers (PSPs), and Credential Providers (CPs)" ([UCP README](https://raw.githubusercontent.com/Universal-Commerce-Protocol/ucp/main/README.md)).
- Price: not stated in the sources I read. I did not open its maintainers list, so I make no claim about who runs it.
- Checks the terms before paying? Not stated in the sources I read.

### 4. Visa Trusted Agent Protocol

- What it does: "a standardized, cryptographic method for an AI agent to prove its identity and associated authorization directly to merchants" ([Visa TAP README](https://raw.githubusercontent.com/visa/trusted-agent-protocol/main/README.md)).
- Who it is for: merchants, who must answer "Does the agent carry valid instructions from the user to make this purchase?", and the agents that serve them ([Visa TAP README](https://raw.githubusercontent.com/visa/trusted-agent-protocol/main/README.md)).
- Price: not stated in the sources I read.
- Checks the terms before paying? Not stated in the sources I read. It checks who the agent is and whether it is authorised. The README names "managing subscriptions" as a task agents can do ([Visa TAP README](https://raw.githubusercontent.com/visa/trusted-agent-protocol/main/README.md)).

### 5. x402 (started by Coinbase, now under the x402 Foundation)

- What it does: "an open standard for internet native payments". The Coinbase repository says it moved under the x402 Foundation and is "now a development fork" ([x402 README](https://raw.githubusercontent.com/coinbase/x402/main/README.md)).
- Who it is for: services that charge per request, and the agents that pay them. The README's example puts a payment middleware on a `GET /weather` endpoint ([x402 README](https://raw.githubusercontent.com/coinbase/x402/main/README.md)).
- Price: not stated in the sources I read.
- Checks the terms before paying? Not stated in the sources I read. It pays for API calls. It is not about consumer checkouts.

### 6. Stripe's agent tools

- What they are: Stripe's `@stripe/agent-toolkit` package is now deprecated, with the note "use native MCP support with Stripe MCP". "Stripe hosts a remote MCP server at `https://mcp.stripe.com`" ([Stripe AI README](https://raw.githubusercontent.com/stripe/agent-toolkit/main/README.md)). Stripe also co-maintains ACP (item 1).
- Who it is for: developers who build on Stripe ([Stripe AI README](https://raw.githubusercontent.com/stripe/agent-toolkit/main/README.md)).
- Price: not stated in the sources I read.
- Checks the terms before paying? Not stated in the sources I read.

### 7. Privacy.com MCP server (virtual cards)

- What it does: "Local MCP server for the Privacy.com API. Manage virtual cards, transactions, and spend controls through any MCP-compatible AI client." Its tools include `pause_card` and `update_card_spend_limit`. The README shows how to add it to Claude Code with `claude mcp add` ([npm: @privacy-com/privacy-mcp](https://registry.npmjs.org/@privacy-com/privacy-mcp)).
- Who it is for: Privacy.com account holders who use an MCP client. It needs a Privacy.com API key ([npm: @privacy-com/privacy-mcp](https://registry.npmjs.org/@privacy-com/privacy-mcp)).
- Price: not checked. The Privacy.com pricing page was blocked.
- Checks the terms before paying? Not stated in the sources I read. It limits the amount and can pause a card.
- Why it matters: it reaches users the same way Guardrail does, as an MCP server in Claude Code. It is a natural partner. The card caps the amount, and Guardrail checks the deal.

### 8. Claude in Chrome (Anthropic)

- What it does: a browsing agent. It "is available on paid plans (Pro, Max, Ultra, Team, and Enterprise)". In "Manually approve" mode, "Claude pauses and asks for approval before each action" ([permissions guide, dated 18 Nov 2026](https://support.claude.com/en/articles/12902446-claude-in-chrome-permissions-guide)).
- Purchases: "Claude is prohibited from taking following actions regardless of permissions: Making purchases or financial transactions" ([permissions guide](https://support.claude.com/en/articles/12902446-claude-in-chrome-permissions-guide)). The safety page also says "Claude asks for permission before accessing financial sites", and that you are responsible for "Purchases or financial transactions" Claude makes for you ([safety page](https://support.claude.com/en/articles/12902428-use-claude-in-chrome-safely)). The two pages do not fully agree.
- Price: the paid plans above. The pages give no dollar price.
- Checks the terms before paying? No. Per the permissions guide, it does not make purchases at all.

### 9. ToS;DR browser extension (Terms of Service; Didn't Read)

- What it does: rates "website terms & privacy policies, from very good (class A) to very bad (class E)", and shows "an unintrusive icon in the toolbar" ([ToS;DR extension README](https://raw.githubusercontent.com/tosdr/browser-extensions/master/README.md)).
- Who it is for: people who want to know their rights on a website ([ToS;DR extension README](https://raw.githubusercontent.com/tosdr/browser-extensions/master/README.md)).
- Price: not stated in the sources I read.
- Checks the terms before paying? Not for one purchase. It grades a whole site's terms and privacy policy. The README does not describe reading a checkout's price, renewal or cancellation terms.

## Comparison

| Product | Group | For | Reads the terms of this purchase before paying? | What it controls before paying | Price | Weaker spot |
| --- | --- | --- | --- | --- | --- | --- |
| **Guardrail** | Terms check | People who let agents buy; agent builders | Yes. Trial, renewal, lock-in, cancellation and fees, each with a quote ([README](../README.md)) | Allow, Ask me or Block against your own rules | Free, MIT licence ([LICENSE](../LICENSE)); you pay Fireworks, $0.0005 for the ADT check ([SAVINGS](SAVINGS.md)) | New, no users yet. Runs on your own computer and needs your own Fireworks key. Advisory: it "doesn't hold your card or stop a payment by itself" ([page.tsx](../src/app/page.tsx)) unless the experimental hook ([hooks/README.md](../hooks/README.md)) is installed |
| ACP (OpenAI, Stripe) | Checkout protocol | Merchants, agents, payment providers | Not stated; carries links to terms | Checkout sessions ChatGPT completes | Not stated | Merchant side; beta |
| AP2 | Payment protocol | Agent builders, merchants | Not stated | Signed approval of the exact goods | Not stated | Proves consent, not fairness |
| UCP | Commerce protocol | Agents, businesses, PSPs | Not stated | Checkout sessions | Not stated | Owners not checked |
| Visa TAP | Card network | Merchants, agents | Not stated | Agent identity and authorisation | Not stated | Merchant side |
| x402 | Agent payments | Paid APIs, agents | Not stated | Pay per request | Not stated | Not for consumer checkouts |
| Stripe MCP | Stripe tools | Stripe developers | Not stated | Stripe API actions | Not stated | Merchant side |
| Privacy.com MCP | Virtual cards | Privacy.com users with agents | Not stated | Spend limits, pause a card | Not checked | Caps the amount, not the deal |
| Claude in Chrome | Agent's own guard | Paid Claude plans | No (no purchases) | Approval per action; purchases prohibited | Paid plans | Can't buy at all |
| ToS;DR | Terms reader | Web users | No (whole site, not one purchase) | Grade per site | Not stated | No price or renewal terms |

"Not stated" means not stated in the sources I read.

## Who would switch, and why

Few people would switch away from anything. They would **add** Guardrail, because the products above solve a different problem.

- People who already let an agent buy through Claude Code or Claude Desktop. A $100 card cap, such as one set through the Privacy.com MCP server, lets through a 7-day free trial that becomes "$59/month". Guardrail answers Ask me on that page ([saved Coursera page](../examples/02-free-trial-coursera-plus.txt), [README](../README.md)).
- Teams building shopping agents. ACP and AP2 move the order and the payment. Calling `check_purchase` before the confirm step gives the agent quoted terms and a repeatable verdict to show the user.
- People who read fine print by hand today. That is the real thing Guardrail replaces.

## The biggest threat

The checkout protocols themselves. ACP already carries links to `terms_of_use` and `return_policy` ([ACP checkout RFC](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/rfcs/rfc.agentic_checkout.md)). AP2 already makes the agent "repeat back" what it will buy before the user approves ([AP2 overview](https://raw.githubusercontent.com/google-agentic-commerce/AP2/main/docs/overview.md)). If either one adds structured fields for renewal, trial and cancellation, and the agent shows them at that step, most of Guardrail's consumer value inside that agent disappears.

## Why won't ChatGPT or Visa just build this?

Honest answer: they could, and they would do it well inside their own checkout. The rest of this section is my reading, not a sourced fact.

1. Incentives. ACP pitches itself to businesses as a way to "Reach more customers" ([ACP README](https://raw.githubusercontent.com/agentic-commerce-protocol/agentic-commerce-protocol/main/README.md)). Visa TAP exists so merchants can trust agents ([Visa TAP README](https://raw.githubusercontent.com/visa/trusted-agent-protocol/main/README.md)). A check that says "Block" to merchants' own terms works against the conversion those programmes sell. They may build a neutral summary. A rule that blocks is less likely.
2. Scope. Each one covers its own rails. Guardrail applies one set of rules in Claude Code, any MCP client, its Chrome extension and its own web page, and keeps one log ([page.tsx](../src/app/page.tsx)).
3. Ownership. Guardrail is open source and runs on the user's computer. The rules belong to the user, not to the platform.

None of this is a moat. If OpenAI ships a terms check in ChatGPT checkout, Guardrail's place is the agents and pages that have no such check.

## Positioning

For people and teams who let AI agents buy things, Guardrail reads the checkout page before anyone pays and holds its terms (renewals, trials, lock-ins, fees) to your own rules, with quotes from the page as proof. Payment tools such as virtual cards and agent payment protocols decide how much an agent may spend and where; Guardrail decides whether the deal is one you would accept, and works alongside them.

## Not verified: pages the network blocked

I could not open these, so they are not in the analysis. Check them in a normal browser before quoting anything about them:

- Card networks: Visa Intelligent Commerce, Mastercard Agent Pay (visa.com, mastercard.com).
- Shopping agents: ChatGPT Instant Checkout launch post (openai.com), Perplexity and PayPal Instant Buy (paypal.com), Amazon Buy for Me (aboutamazon.com), Google agentic checkout help pages (support.google.com).
- Subscription managers: Rocket Money (rocketmoney.com), Capital One subscription management (capitalone.com).
- Shopping extensions: PayPal Honey (joinhoney.com), Capital One Shopping (capitaloneshopping.com).
- Prices: Privacy.com plans (privacy.com).
