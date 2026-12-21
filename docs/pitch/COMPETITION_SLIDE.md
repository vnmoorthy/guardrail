# Competition slide and video notes

Sources for every claim here are in [docs/COMPETITORS.md](../COMPETITORS.md). Read on 20 Dec 2026.

## The slide

**Title (8 words):** They cap the spend. Guardrail checks the deal.

| Tool | What it controls before paying | Reads this purchase's terms? |
| --- | --- | --- |
| Virtual cards (Privacy.com MCP server) | Spend limit, pause a card | Not in the docs we read |
| Checkout protocols (ACP for ChatGPT, AP2, Visa TAP) | The order, the payment, the user's signed OK, the agent's identity | Not in the docs we read. ACP passes a link to the terms |
| The agent's own guard (Claude in Chrome) | Approval per action. Purchases are not allowed at all | No |
| **Guardrail** | Your rules: Allow, Ask me or Block | **Yes, with quotes from the page** |

**Takeaway:** Payment tools decide how much an agent may spend. Guardrail decides whether the deal is one you'd accept.

**Source line:** ACP and AP2 specs, Visa Trusted Agent Protocol README, Privacy.com MCP README, Claude in Chrome help center. Read 20 Dec 2026. Full list: docs/COMPETITORS.md.

Say it out loud like this: "These tools sit next to Guardrail, not against it. A card limit can stop a $600 charge. It won't stop a free trial that turns into $59 a month." (The Coursera example: [saved page](../../examples/02-free-trial-coursera-plus.txt).)

## Three ways to make the video stronger

1. **Business value (30%): open on the ADT problem, not on the product.** The first 20 seconds: "I asked my agent for the cheapest home security plan. The page said $49.99. The real deal was $599 today, a 36 month plan and early cancellation fees: $1,198.88 in the first year." All of those numbers are in the saved ADT replay ([adt-replay.ts](../../src/components/home/adt-replay.ts)). Then say who it is for in one line: people who let AI agents buy for them, and the teams who build those agents.

2. **Market readiness (25%): show the real install and the real stop, in under 40 seconds.** Copy the `claude mcp add guardrail ...` line from `/connect`. Ask Claude Code to buy the ADT plan, and let the audience watch `check_purchase` return BLOCK and Claude stop. Then open `/activity` and show the entry. Run the three saved examples before you record, so the log is not empty.

3. **Technical execution (20%): show why Fireworks matters, with the numbers from the repo.** Put the replay footer ("read by the model in 0.95 s") on screen, then one line from [SAVINGS.md](../SAVINGS.md): the ADT check cost $0.0005 on Fireworks, against $0.032 for the same tokens at Claude Fable 5.2 list prices. Say that the verdict is plain code, not the model ("same terms, same answer"), and that quotes not found on the page are never shown as evidence. Keep the competition slide to about 10 seconds. That protects the presentation score too.

One fix before recording: the brief pairs "$0.0005 a check" with "$0.033 on Fable 5.2". In SAVINGS.md those come from different rows. Say "$0.0005 against $0.032" for ADT, or "$0.00043 against $0.033" for the mean of all checks.

## The six hardest questions, with honest answers

**1. Why won't OpenAI or Visa just build this?**
They could, inside their own checkout, and the ACP spec already carries a link to the terms. We work on the buyer's side, across every agent and page, with rules the user owns, and a programme that sells merchants more conversions has less reason to build a Block button.

**2. It's advisory. What stops the agent from paying anyway?**
Today, only the agent obeying the tool result, unless the experimental Claude Code hook is installed, and that hook is a keyword gate, not a hard block ([hooks/README.md](../../hooks/README.md)). Real enforcement belongs at the payment layer, which is why we treat card controls as partners.

**3. What if the model misreads the page?**
It can: every quote is checked against the page text, unverified quotes are never shown as evidence, and the verdict is plain code over the extracted terms. A term the model misses will not be flagged, so we call it guidance, not advice ([page.tsx](../../src/app/page.tsx)).

**4. How do you make money?**
We don't yet: it is free and open source, and the user pays Fireworks about $0.0005 for a check like ADT. The likely paths are a hosted check API for agent builders or licensing to wallets and card programmes, and neither is tested.

**5. Do you have users?**
No. The next step is to put the MCP server in front of people who already let agents buy, and measure how often real checkouts come back Ask me or Block.

**6. A local install and your own API key: isn't that too much friction?**
For consumers, yes; today's user is a developer or power user who already runs Claude Code. A hosted version would remove the key and the install, and it is not built.
