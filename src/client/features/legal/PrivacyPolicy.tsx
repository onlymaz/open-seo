import { BRAND_NAME } from "@/shared/brand";
import { LegalPage, OperatorBlock, legalOperator } from "./LegalPage";

export function PrivacyPolicy() {
  const name = BRAND_NAME;
  return (
    <LegalPage title="Privacy Policy">
      <p>
        This policy explains what personal data {name} processes, why, and the
        rights you have under the EU General Data Protection Regulation (GDPR).
      </p>

      <h2>1. Who is responsible</h2>
      <p>The controller of your personal data is:</p>
      <OperatorBlock />

      <h2>2. What we collect</h2>
      <ul>
        <li>
          <strong>Account data:</strong> your name, email address and password
          (stored only as a secure hash), and the workspace you belong to.
        </li>
        <li>
          <strong>Billing data:</strong> your subscription status, number of
          seats and billing email. Card details are entered on Stripe&apos;s
          page and never reach us.
        </li>
        <li>
          <strong>Content you add:</strong> the websites, keywords, competitors,
          reports and notes you save in your projects.
        </li>
        <li>
          <strong>Connected accounts:</strong> if you connect Google Search
          Console or Google Analytics, the reports you ask us to fetch from
          them.
        </li>
        <li>
          <strong>Technical data:</strong> IP address, browser and request logs
          needed to run and secure the service.
        </li>
      </ul>

      <h2>3. Why we use it, and the legal basis</h2>
      <ul>
        <li>
          To provide the service you signed up for, including your free trial
          and subscription (performance of a contract, Art. 6(1)(b) GDPR).
        </li>
        <li>
          To keep accounts secure, prevent abuse (for example repeated free
          trials) and fix errors (legitimate interests, Art. 6(1)(f) GDPR).
        </li>
        <li>
          To keep invoices and payment records as tax law requires (legal
          obligation, Art. 6(1)(c) GDPR).
        </li>
        <li>
          To send emails about your account, such as password resets and billing
          notices. We do not send marketing emails without your consent.
        </li>
      </ul>

      <h2>4. Who we share it with</h2>
      <p>
        We use these service providers, each bound by a data processing
        agreement:
      </p>
      <ul>
        <li>Cloudflare: hosting, database and file storage.</li>
        <li>Stripe and Autumn: payments and subscription management.</li>
        <li>
          External SEO data providers (only when configured): we send the
          domains and keywords you search for, not your personal details.
        </li>
        <li>
          Google: only when you connect Search Console or Analytics yourself.
        </li>
        <li>
          AI model providers: only the text of requests you make to AI features.
        </li>
      </ul>
      <p>
        We do not sell your personal data. Some providers are outside the
        European Economic Area; transfers rely on the EU Standard Contractual
        Clauses or an adequacy decision.
      </p>

      <h2>5. How long we keep it</h2>
      <p>
        We keep your data while your account is open. When you delete your
        account, we delete your personal data and project content within 30
        days, except billing records we must keep under tax law (usually up to
        10 years) and a one-way hashed record of a used free trial, kept to
        prevent repeat trials.
      </p>

      <h2>6. Cookies</h2>
      <p>
        We use only the cookies needed to keep you signed in and secure the
        service. We do not use advertising cookies.
      </p>

      <h2>7. Your rights</h2>
      <p>
        You can ask to access, correct, delete or export your data, restrict or
        object to its use, and withdraw any consent at any time. Email{" "}
        <a href={`mailto:${legalOperator.email}`}>{legalOperator.email}</a>. You
        can also delete your account yourself in Settings. You have the right to
        complain to the data protection authority in your country.
      </p>

      <h2>8. Changes</h2>
      <p>
        If we change this policy materially, we will tell you by email or in the
        app before the change takes effect.
      </p>
    </LegalPage>
  );
}
