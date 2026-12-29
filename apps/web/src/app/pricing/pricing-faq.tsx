const questions = [
  {
    question: "Can I upgrade or downgrade at any time?",
    answer:
      "Yes. You can upgrade from Free to Pro or switch between billing intervals at any time directly in your Organization Settings. Prorated credits are automatically applied by Stripe.",
  },
  {
    question: "Do you train AI models on our proprietary code?",
    answer:
      "Never. DevOrbyx maintains a strict zero-retention code privacy policy. Code snippets are processed in ephemeral memory for the duration of the review and never stored or used for model retraining.",
  },
  {
    question: "What happens if my team exceeds monthly PR review quotas?",
    answer:
      "If you reach your plan quota, you will receive an in-app alert. You can upgrade to Pro or contact us for temporary limit increases. Existing code reviews are never interrupted.",
  },
  {
    question: "How does GitHub App integration work?",
    answer:
      "DevOrbyx connects via standard GitHub Webhooks. When a pull request is opened or updated, our deterministic guardrails and AI agents automatically analyze the diff and leave comments.",
  },
];

/** Displays answers about billing, code privacy, quotas, and the GitHub App. */
export function PricingFaq() {
  return (
    <section aria-labelledby="pricing-faq-title" className="grid items-start gap-6 lg:grid-cols-3">
      <h2
        id="pricing-faq-title"
        className="font-heading text-2xl font-semibold tracking-tight sm:text-display lg:max-w-xs"
      >
        Frequently Asked Questions
      </h2>
      <div className="divide-y divide-border border-y border-border lg:col-span-2">
        {questions.map(({ question, answer }) => (
          <div key={question} className="space-y-2 py-4">
            <h3 className="text-base font-semibold">{question}</h3>
            <p className="max-w-[65ch] text-sm leading-relaxed text-muted-foreground">{answer}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
