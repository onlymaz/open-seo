import { BRAND_NAME } from "@/shared/brand";
import {
  TEAM_PLAN_SEAT_PRICE_EUR,
  TEAM_PLAN_TRIAL_MONTHS,
} from "@/shared/billing";
import { LegalPage, OperatorBlock, legalOperator } from "./LegalPage";

export function TermsOfService() {
  const name = BRAND_NAME;
  const trial =
    TEAM_PLAN_TRIAL_MONTHS === 1
      ? "one month"
      : `${String(TEAM_PLAN_TRIAL_MONTHS)} months`;
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms govern your use of {name}, an online SEO tool. By creating
        an account you agree to them.
      </p>

      <h2>1. Who provides the service</h2>
      <OperatorBlock />

      <h2>2. The service</h2>
      <p>
        {name} helps you research keywords, track rankings, audit websites and
        monitor backlinks. Some data comes from third parties (for example
        search engines and SEO data providers); we cannot guarantee that it is
        complete or accurate, and rankings can change at any time.
      </p>

      <h2>3. Your account</h2>
      <ul>
        <li>You must be at least 18 and give accurate details.</li>
        <li>
          Keep your password safe. You are responsible for activity in your
          workspace, including by people you invite.
        </li>
        <li>
          The service is meant for business and professional use. If you use it
          as a consumer, the consumer rights in section 6 apply in full.
        </li>
      </ul>

      <h2>4. Free trial and price</h2>
      <ul>
        <li>
          New workspaces get a free trial of {trial}. A payment card is needed
          to start it, and one trial is allowed per person and per workspace.
        </li>
        <li>
          After the trial, the subscription costs €{TEAM_PLAN_SEAT_PRICE_EUR}{" "}
          per user per month, billed monthly in advance through Stripe, plus VAT
          where it applies. The number of users is the number of members in your
          workspace.
        </li>
        <li>
          We remind you before the trial ends. If you cancel before it ends, you
          pay nothing.
        </li>
        <li>
          The subscription renews every month until cancelled. Adding members
          increases the next charge; removing them reduces it.
        </li>
      </ul>

      <h2>5. Cancelling</h2>
      <p>
        You can cancel at any time from the Billing page. Access continues until
        the end of the month already paid for, and no further charges are made.
        Payments already made are not refunded, except where the law requires.
      </p>

      <h2>6. Consumers in the EU</h2>
      <p>
        If you are a consumer, you may withdraw from the contract within 14 days
        of signing up without giving a reason, by emailing{" "}
        <a href={`mailto:${legalOperator.email}`}>{legalOperator.email}</a>. If
        you asked us to start the service during those 14 days, we may charge a
        proportionate amount for the time used. Nothing in these terms limits
        rights you have under consumer law.
      </p>

      <h2>7. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>break the law or infringe anyone&apos;s rights;</li>
        <li>
          attack, overload or try to gain unauthorised access to the service or
          the websites it checks;
        </li>
        <li>
          resell the service or its data as a standalone product, or create
          accounts to obtain repeated free trials.
        </li>
      </ul>
      <p>We may suspend accounts that break these rules.</p>

      <h2>8. Your content</h2>
      <p>
        You keep all rights in what you add to {name}. You give us permission to
        store and process it only to provide the service. You can export or
        delete it at any time.
      </p>

      <h2>9. Availability and liability</h2>
      <p>
        We work to keep the service available but cannot promise it will be
        uninterrupted. We are fully liable for damage caused intentionally or
        through gross negligence, and for injury to life, body or health. For
        other damage our liability is limited to the fees you paid in the 12
        months before the event. This does not limit any liability that cannot
        be limited by law.
      </p>

      <h2>10. Changes to these terms</h2>
      <p>
        We will notify you at least 30 days before material changes take effect.
        If you do not agree, you may cancel before then.
      </p>

      <h2>11. Law and disputes</h2>
      <p>
        These terms are governed by the law of {legalOperator.country}. If you
        are a consumer, you also keep the protection of the mandatory law of the
        country where you live, and you may bring a claim in your local courts.
      </p>
    </LegalPage>
  );
}
