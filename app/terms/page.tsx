import { Legal } from "@/components/Public";
import { APP_NAME, COMPANY, SUPPORT } from "@/lib/brand";
export const metadata = { title: `Terms: ${APP_NAME}`, robots: { index: false } };
export default function Terms() {
  const co = COMPANY || "[company name]", mail = SUPPORT || "[contact email]";
  return (<Legal title="Terms of service">
    <p>These terms are between you and {co}, [registered address], for the use of {APP_NAME}.</p>
    <h2>The service</h2><p>{APP_NAME} plans topics, writes drafts, suggests page changes and publishes posts that a person on your side has approved. Your plan sets how many websites, posts and AI actions are included.</p>
    <h2>You approve, you are responsible</h2><p>Drafts are written with the help of AI and can contain mistakes. You must read each post before approving it. You are responsible for what is published on your website, including health, legal and financial statements, and for having the rights to material you upload.</p>
    <h2>No promise of results</h2><p>Search engines decide their own results. We do not promise positions, visits or sales.</p>
    <h2>Your account</h2><p>Keep your sign-in private. Connect only websites you own or may work on. Do not use the service for unlawful content or spam.</p>
    <h2>Trial, plans and payment</h2><p>A trial ends by itself on the date shown under “Plan and usage”. [Prices, taxes, payment terms, renewal and refunds.] When a trial or plan ends, no new posts are written. Published posts stay on your website.</p>
    <h2>Ending</h2><p>You can stop at any time by writing to {mail}. We may pause an account that breaks these terms. [Notice period, export and deletion of data.]</p>
    <h2>Liability and law</h2><p>[Limits of liability, governing law and courts.]</p>
    <p className="muted">Date: [date]</p></Legal>);
}
