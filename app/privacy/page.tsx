import { Legal } from "@/components/Public";
import { APP_NAME, COMPANY, SUPPORT } from "@/lib/brand";
export const metadata = { title: `Privacy: ${APP_NAME}`, robots: { index: false } };
export default function Privacy() {
  const co = COMPANY || "[company name]", mail = SUPPORT || "[contact email]";
  return (<Legal title="Privacy notice">
    <p>{co} (“we”) runs {APP_NAME}. This notice says what we store, why, and what you can ask us to do. Contact: {mail}. Address: [registered address].</p>
    <h2>What we store</h2><ul><li>Your email address and sign-in details. Passwords are kept only as a fingerprint by our sign-in provider.</li><li>The websites you connect, and the logins needed to publish on them. Logins are stored encrypted.</li><li>Files you upload, topics, drafts, published posts and settings.</li><li>Search Console numbers for websites you connect: pages, clicks, impressions and positions. No names of visitors.</li><li>A record of who approved a post and who changed access.</li></ul>
    <h2>Why</h2><p>To provide the service you asked for, keep it secure, and answer you. [Legal basis, to be completed for each country you serve.]</p>
    <h2>Who works for us</h2><p>Hosting, database, sign-in and task-running providers, and the AI provider that writes and checks text, process data for us. Text you enter, uploaded facts and drafts are sent to the AI provider for this. [List each provider with its country and agreement.]</p>
    <h2>How long</h2><p>While your account is open, and [number] days after it is closed. [Backups: number of days.]</p>
    <h2>Cookies</h2><p>Your browser stores your sign-in and the website you last worked on. We use no advertising cookies. [Confirm before publishing.]</p>
    <h2>Your rights</h2><p>You can ask for a copy of your data, a correction, or deletion. Write to {mail}. [Add the data protection contact and authority for your country.]</p>
    <p className="muted">Date: [date]</p></Legal>);
}
