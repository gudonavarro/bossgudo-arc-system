<script setup lang="ts">
const route = useRoute();
const legalReturnPath = computed(() => {
  const from = route.query.from;
  return typeof from === "string" && from.startsWith("/") && !from.startsWith("//")
    ? from
    : "/";
});

useHead({
  title: "Terms of Use | BOSSGUDO A.R.C. AQUA FARM",
  meta: [
    {
      name: "description",
      content:
        "Review the terms for using the BOSSGUDO A.R.C. AQUA FARM website, customer accounts, bookings, and services.",
    },
  ],
});
</script>

<template>
  <LegalDocumentDialog
    title="Terms of Use"
    description="The terms that apply when you access or use the BOSSGUDO A.R.C. AQUA FARM website."
  >
    <article class="legal-document">
      <p class="mb-6 text-sm font-medium text-base-content/65">
        <strong>BOSSGUDO A.R.C. AQUA FARM</strong><br>
        <strong>Effective Date:</strong> December 30, 2026
      </p>

      <section class="legal-section">
        <h2>1. Acceptance of Terms</h2>
        <p>Welcome to the BOSSGUDO A.R.C. AQUA FARM website.</p>
        <p>
          By accessing or using this website, you agree to comply with these Terms of Use and all applicable laws and regulations of the Republic of the Philippines.
        </p>
        <p>If you do not agree with these terms, please refrain from accessing or using the website.</p>
      </section>

      <section class="legal-section">
        <h2>2. Website Purpose and Services</h2>
        <p>
          The BOSSGUDO A.R.C. AQUA FARM website is designed to provide customers with information and convenient access to the business's products and services.
        </p>
        <p>The website may include the following features:</p>
        <ul>
          <li>Information about crayfish products and availability.</li>
          <li>Pond installation and related services.</li>
          <li>Online customer inquiries and assistance.</li>
          <li>Chatbot-based customer support.</li>
          <li>Online pond installation and service booking requests.</li>
          <li>Customer account and booking management.</li>
          <li>Customer communication and service updates.</li>
        </ul>
        <p>The availability of products and services may depend on business operations and current availability.</p>
      </section>

      <section class="legal-section">
        <h2>3. User Responsibilities</h2>
        <p>By using this website, you agree to:</p>
        <ul>
          <li>Provide accurate, complete, and updated information.</li>
          <li>Use the website only for legitimate and authorized purposes.</li>
          <li>Submit genuine inquiries and booking requests.</li>
          <li>Maintain the confidentiality of your account credentials.</li>
          <li>Avoid activities that may disrupt website operations.</li>
          <li>Respect the rights and privacy of other users and the business.</li>
        </ul>
        <p>You must not:</p>
        <ul>
          <li>Submit false or misleading information.</li>
          <li>Attempt to access another user's account without authorization.</li>
          <li>Interfere with website security or functionality.</li>
          <li>Upload malicious files or harmful software.</li>
          <li>Use the website for fraudulent, illegal, or unauthorized activities.</li>
          <li>Copy or misuse website content without permission.</li>
        </ul>
      </section>

      <section class="legal-section">
        <h2>4. Customer Accounts</h2>
        <p>Certain website features may require customers to create an account.</p>
        <p>Customers are responsible for maintaining the confidentiality of their login credentials and all activities performed through their accounts.</p>
        <p>Customers must provide accurate registration information and notify the business if they suspect unauthorized access to their accounts.</p>
        <p>
          BOSSGUDO A.R.C. AQUA FARM reserves the right to restrict or suspend accounts involved in fraudulent activities, misuse, or violations of these Terms of Use, subject to applicable law.
        </p>
      </section>

      <section class="legal-section">
        <h2>5. Booking and Appointment Policy</h2>
        <p>Customers may submit booking requests through the website for pond installation and other available services.</p>
        <p>Submitting a booking request does not automatically guarantee an appointment.</p>
        <p>All booking requests are subject to review and approval by BOSSGUDO A.R.C. AQUA FARM.</p>
        <p>The booking process may involve the following stages:</p>
        <ul>
          <li><strong>Pending:</strong> The booking request has been submitted and is awaiting review.</li>
          <li><strong>Approved:</strong> The business has accepted the booking request, subject to any remaining requirements.</li>
          <li><strong>Confirmed:</strong> The booking has been finalized after the necessary confirmation requirements have been completed.</li>
          <li><strong>Completed:</strong> The requested service has been carried out.</li>
        </ul>
        <p>The business reserves the right to decline, reschedule, or request additional information regarding a booking based on service availability and operational requirements.</p>
        <p>Customers are responsible for ensuring that their submitted booking information is accurate.</p>
      </section>

      <section class="legal-section">
        <h2>6. Payments and Down Payment</h2>
        <p>Certain services may require a down payment before a booking can be finalized.</p>
        <p>Unless otherwise communicated by the business, the required down payment may be equivalent to 50% of the agreed service amount.</p>
        <p>Payment instructions, including applicable GCash details, will be provided through authorized business communication channels.</p>
        <p>Customers must provide valid payment information or proof of payment when requested.</p>
        <p>Payments and submitted proof of payment are subject to verification by the business. A submitted payment receipt does not automatically mean that payment has been verified or that a booking has been confirmed.</p>
        <p>Customers should contact the business directly for payment concerns, adjustments, or clarification regarding service fees.</p>
      </section>

      <section class="legal-section">
        <h2>7. Product and Service Information</h2>
        <p>
          BOSSGUDO A.R.C. AQUA FARM makes reasonable efforts to provide accurate information regarding its crayfish products, pond installation services, prices, and other business offerings.
        </p>
        <p>However, product availability, pricing, service details, and schedules may change depending on business operations.</p>
        <p>Customers are encouraged to contact the business directly to verify important information before making purchasing or booking decisions.</p>
      </section>

      <section class="legal-section">
        <h2>8. Chatbot and Customer Assistance</h2>
        <p>The website may provide an automated chatbot to answer frequently asked questions and assist customers with general information about crayfish products and pond installation services.</p>
        <p>Although reasonable efforts are made to provide helpful and accurate chatbot responses, automated answers may not always reflect current business information or specific customer circumstances.</p>
        <p>Chatbot responses do not constitute official booking approval, payment verification, or a binding commitment from the business.</p>
        <p>For important matters, customers should contact an authorized representative of BOSSGUDO A.R.C. AQUA FARM.</p>
      </section>

      <section class="legal-section">
        <h2>9. Intellectual Property Rights</h2>
        <p>
          All website materials, including text, images, graphics, logos, designs, and other content, are owned by BOSSGUDO A.R.C. AQUA FARM or their respective owners unless otherwise stated.
        </p>
        <p>Users are prohibited from copying, reproducing, distributing, modifying, or commercially using website materials without prior authorization from the appropriate owner.</p>
      </section>

      <section class="legal-section">
        <h2>10. Website Availability and Maintenance</h2>
        <p>BOSSGUDO A.R.C. AQUA FARM strives to maintain the website's availability, security, and functionality.</p>
        <p>However, temporary interruptions may occur due to:</p>
        <ul>
          <li>Scheduled maintenance.</li>
          <li>Technical issues.</li>
          <li>Internet or hosting service interruptions.</li>
          <li>Database or server-related problems.</li>
          <li>Other circumstances beyond reasonable control.</li>
        </ul>
        <p>The business reserves the right to update, modify, suspend, or discontinue website features when necessary.</p>
      </section>

      <section class="legal-section">
        <h2>11. Limitation of Liability</h2>
        <p>
          BOSSGUDO A.R.C. AQUA FARM shall not be held responsible for damages arising from circumstances beyond its reasonable control, temporary website interruptions, inaccurate information voluntarily submitted by customers, or unauthorized use of customer accounts resulting from the customer's failure to protect their credentials.
        </p>
        <p>Nothing in these Terms of Use excludes liability or limits consumer rights where such exclusion or limitation is prohibited by applicable Philippine law.</p>
      </section>

      <section class="legal-section">
        <h2>12. Third-Party Links and Services</h2>
        <p>Our website may contain links or integrations with external websites and third-party services.</p>
        <p>BOSSGUDO A.R.C. AQUA FARM does not control and is not responsible for the content, availability, security, or privacy practices of these external platforms.</p>
        <p>Customers are encouraged to review the terms and privacy policies of third-party services they access.</p>
      </section>

      <section class="legal-section">
        <h2>13. Privacy and Personal Information</h2>
        <p>The collection and processing of personal information through this website are governed by our <NuxtLink :to="{ path: '/privacy-policy', query: { from: legalReturnPath } }" class="link link-primary">Privacy Policy</NuxtLink>.</p>
        <p>By using the website, customers acknowledge that personal information may be processed for legitimate business purposes and other applicable lawful purposes as explained in the Privacy Policy.</p>
        <p>Customers are encouraged to review our Privacy Policy to understand how their personal information is handled.</p>
      </section>

      <section class="legal-section">
        <h2>14. Suspension and Termination</h2>
        <p>BOSSGUDO A.R.C. AQUA FARM reserves the right to restrict, suspend, or terminate access to website features when a user violates these Terms of Use, engages in fraudulent activities, or threatens the security and proper operation of the website.</p>
        <p>Such actions will be carried out subject to applicable laws and regulations.</p>
      </section>

      <section class="legal-section">
        <h2>15. Amendments to These Terms</h2>
        <p>BOSSGUDO A.R.C. AQUA FARM may revise or update these Terms of Use when necessary.</p>
        <p>Changes will be published on this page with the updated effective date.</p>
        <p>Customers are encouraged to review these terms periodically to remain informed of applicable changes.</p>
      </section>

      <section class="legal-section">
        <h2>16. Governing Law</h2>
        <p>These Terms of Use shall be governed by and interpreted in accordance with the laws of the Republic of the Philippines.</p>
        <p>Any disputes arising from the use of this website shall be handled in accordance with applicable Philippine laws and regulations.</p>
      </section>

      <section class="legal-section">
        <h2>17. Contact Information</h2>
        <p>For questions, concerns, or clarifications regarding these Terms of Use, please contact:</p>
        <p>
          <strong>Business Name:</strong> BOSSGUDO A.R.C. AQUA FARM<br>
          <strong>Email Address:</strong> <a class="link link-primary" href="mailto:gudonavarro@gmail.com">gudonavarro@gmail.com</a>
        </p>
      </section>
    </article>
  </LegalDocumentDialog>
</template>
