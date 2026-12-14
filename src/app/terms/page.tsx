import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="14 December 2026">
      <section><h2>The service</h2>
        <p>SpendWise helps you record and understand your personal spending. It is provided as is, without warranties, and may change or be unavailable at times.</p>
      </section>
      <section><h2>Not financial advice</h2>
        <p>Insights, trends, estimates and potential savings are calculated from the data you provide and are for information only. They are not financial, tax or investment advice.</p>
      </section>
      <section><h2>Your account</h2>
        <ul>
          <li>Keep your password private; you are responsible for activity on your account.</li>
          <li>Only enter data you have the right to use.</li>
          <li>Don&apos;t attempt to access other people&apos;s data or disrupt the service.</li>
        </ul>
      </section>
      <section><h2>Your data</h2>
        <p>Your data stays yours. See the privacy policy for what is stored and how to export or delete it.</p>
      </section>
    </LegalPage>
  );
}
