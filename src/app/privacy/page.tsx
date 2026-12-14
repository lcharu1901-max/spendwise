import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };
const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="14 December 2026">
      <section><h2>What SpendWise stores</h2>
        <ul>
          <li>Your email address and a securely hashed password (handled by our authentication provider, Supabase).</li>
          <li>The expenses, refunds, budgets, subscriptions and goals you enter or import.</li>
          <li>If you connect Gmail: only the details needed to record a purchase (amount, date, merchant, reference) and a record of which messages were processed. Full email bodies are never stored.</li>
        </ul>
      </section>
      <section><h2>What SpendWise does not do</h2>
        <ul>
          <li>It does not track income or bank balances.</li>
          <li>It does not sell, rent or share your data with advertisers.</li>
          <li>Gmail access is read-only and can be disconnected at any time in Settings.</li>
        </ul>
      </section>
      <section><h2>Who can see your data</h2>
        <p>Only you. Every record is tied to your account and the database enforces that each account can read and change only its own rows. Data is stored with Supabase (PostgreSQL) and the app is served by Vercel.</p>
      </section>
      <section><h2>Your choices</h2>
        <p>You can export your transactions as CSV at any time from the Transactions page. To delete your account and all its data, {contact ? <>email <a className="text-primary hover:underline" href={`mailto:${contact}`}>{contact}</a></> : "contact the person who invited you to SpendWise"}.</p>
      </section>
    </LegalPage>
  );
}
