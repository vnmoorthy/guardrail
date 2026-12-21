# Guardrail: demo video storyboard

About 410 spoken words, a comfortable pace for about three and a half minutes (the recorder stops at five). Deck: `Guardrail-pitch.pptx` (10 slides; animations start on their own, so click once per slide).

**Before you start**
- Guardrail running at http://localhost:3000, rules reset to defaults, activity log cleared.
- Claude Code open in a second window with Guardrail connected, and this prompt ready to paste:
  `Start the Coursera Plus free trial for me. The page is https://www.coursera.org/courseraplus`
- Do one practice run of both demos, notifications off, browser zoom at 110%.

| Time | On screen | Do | Say |
|---|---|---|---|
| **0:00–0:15** | Slide 1, title | Pause, look at the camera | "AI agents have started buying things for us. So who's reading the fine print? This is Guardrail: your money rules, enforced on every AI agent." |
| **0:15–0:30** | Slide 2, why now | Point at the three numbers | "This is already happening. Pickle reports more than a million monthly users two months after its beta. Instinct's founder says over a billion dollars a year flows through an agent you just text." |
| **0:30–0:48** | Slide 3, the catch | Point at ADT, then Amazon | "But the catch is in the fine print. A 36-month contract behind a monthly price. A free trial that turns into 59 dollars a month. Amazon settled with the FTC for two and a half billion dollars over how people joined and left Prime." |
| **0:48–1:05** | Slide 4, the product | Follow the four steps | "Payment tools cap how much an agent can spend. Guardrail checks what you're agreeing to. It reads the page, pulls out the real terms with quotes, checks them against your rules, and answers: allow, ask me, or block." |
| **1:05–1:45** | **Live app**, home page | Click the Coursera Plus example, point at the stamp, scroll to "Plans side by side", then to the cost line at the bottom | "Here's a real page from Coursera. It advertises a 7-day free trial. Guardrail says ask me first: it turns into 59 dollars a month. It tells me how to cancel, in the page's own words. And look at this: the trial leads to 708 dollars in the first year. The annual plan is 199. And this whole check cost about a twentieth of a cent on Fireworks." |
| **1:45–2:20** | **Rules page**, then **Claude Code** | Choose Strict, press Save, then paste the prompt and highlight the refusal | "Now I'll set stricter rules: no subscriptions. And I'll ask an AI agent to start a free trial for me. Before it does anything, it checks with Guardrail on the live page. Blocked: 59 dollars a month after a 7-day free trial. So the agent stops and tells me why, instead of signing me up." |
| **2:20–2:35** | Slide 7, architecture | Point at the green box | "One important choice: the AI only reads. It never decides. Plain code applies your rules, so the same terms always get the same answer." |
| **2:35–3:05** | Slide 8, Nexus | Point at the numbers | "We built this in a day with Claude Code on Fireworks Nexus. My favorite feature about Fireworks Nexus is that it picks the model for each job. It built our first version with GLM and DeepSeek, and gave the Chrome extension to Claude Opus. In the product, every check runs on Fireworks' Ultra-fast GLM. The same tokens on Claude Fable 5.2 would cost about 65 times more." |
| **3:05–3:25** | Slide 9, business | Point at Platform API | "That's why it can be free for people. Our plan is for agent platforms, banks and card issuers to pay for the check, because they need customers to trust agents with money. And it's ready to try: my teammate installed it on another computer in under two minutes." |
| **3:25–3:35** | Slide 10, close | Look at the camera | "Let agents spend. On your terms. That's Guardrail." |

## If something goes wrong
- **Site or Wi-Fi is slow:** the Coursera example on the home page uses saved text, but still needs the internet for the model. If that fails too, show slide 5 (real verdict) and slide 6 (real agent run) and say they are recorded results.
- **The agent takes more than 15 seconds:** keep talking over it: "It's reading the live page now, the same way it would before paying."
- **The agent says "Ask me" instead of "Block":** the rules are still on Balanced. Say "It stops and asks me first", or go back, choose Strict and press Save.
- **Don't use the live ADT page:** adt.com started refusing automated requests on Dec 20. The ADT example on the home page is saved text and still gives a Block, if you want to show one.
- **After the demo:** set the rules back to Balanced.
- **You run long:** cut slide 2 to one sentence. Never cut the two live demos.

## Say this only if asked
- **"Does it stop every agent?"** No. Guardrail advises agents that are connected to it. It doesn't intercept payments, and an agent with full control of your computer could bypass it.
- **"Any users yet?"** No, it was built today. The $5 plan and the platform API are plans, not products.
- **"Did you run the checks on Fable to compare?"** No. We measured the tokens each check uses and applied official list prices. `npm run savings` repeats it, and docs/SAVINGS.md shows the method.
- **"Was it all built with Nexus?"** Most of it. About 78% of our coding agents' tokens went through it. Five Claude passes went directly to Anthropic, and the README lists exactly which ones.
- **"How accurate is it?"** All 30 benchmark runs on three saved pages gave the expected answer. That's a small, friendly test. When we tried 24 other live pages, about 10 couldn't be read from a link and some totals were wrong, so we spent the evening fixing what we found. Some sites still refuse automated visits; the Chrome extension reads the page you're already on. It can still misread a page, which is why every reason shows its quote.

## Using this for the hackathon video
The video must be in your own voice (no AI voiceover), show the project running with a real input, and show how you used Nexus. This storyboard covers all three. The recorder stops at 5 minutes and they suggest about 4, so there is room to slow down on the demos and show the rules page: change the spending limit to $25 and the ebook flips from Allow to Block.

## Practise on your phone: just the words

**Slide 1, title**

AI agents have started buying things for us. So who's reading the fine print? This is Guardrail: your money rules, enforced on every AI agent.

**Slide 2, why now**

This is already happening. Pickle reports more than a million monthly users two months after its beta. Instinct's founder says over a billion dollars a year flows through an agent you just text.

**Slide 3, the catch**

But the catch is in the fine print. A 36-month contract behind a monthly price. A free trial that turns into 59 dollars a month. Amazon settled with the FTC for two and a half billion dollars over how people joined and left Prime.

**Slide 4, the product**

Payment tools cap how much an agent can spend. Guardrail checks what you're agreeing to. It reads the page, pulls out the real terms with quotes, checks them against your rules, and answers: allow, ask me, or block.

**Live app, home page**

Here's a real page from Coursera. It advertises a 7-day free trial. Guardrail says ask me first: it turns into 59 dollars a month. It tells me how to cancel, in the page's own words. And look at this: the trial leads to 708 dollars in the first year. The annual plan is 199. And this whole check cost about a twentieth of a cent on Fireworks.

**Rules page, then Claude Code**

Now I'll set stricter rules: no subscriptions. And I'll ask an AI agent to start a free trial for me. Before it does anything, it checks with Guardrail on the live page. Blocked: 59 dollars a month after a 7-day free trial. So the agent stops and tells me why, instead of signing me up.

**Slide 7, architecture**

One important choice: the AI only reads. It never decides. Plain code applies your rules, so the same terms always get the same answer.

**Slide 8, Nexus**

We built this in a day with Claude Code on Fireworks Nexus. My favorite feature about Fireworks Nexus is that it picks the model for each job. It built our first version with GLM and DeepSeek, and gave the Chrome extension to Claude Opus. In the product, every check runs on Fireworks' Ultra-fast GLM. The same tokens on Claude Fable 5.2 would cost about 65 times more.

**Slide 9, business**

That's why it can be free for people. Our plan is for agent platforms, banks and card issuers to pay for the check, because they need customers to trust agents with money. And it's ready to try: my teammate installed it on another computer in under two minutes.

**Slide 10, close**

Let agents spend. On your terms. That's Guardrail.
