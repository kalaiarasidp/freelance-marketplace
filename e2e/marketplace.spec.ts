import { expect, test } from '@playwright/test';

test.describe('SkillBridge Core Marketplace Journey', () => {
  test('register, post project, submit & accept proposal, milestone & simulated payment, chat', async ({
    browser,
  }) => {
    const runId = Date.now().toString(36);
    const clientEmail = `e2e-client-${runId}@example.com`;
    const freelancerEmail = `e2e-freelancer-${runId}@example.com`;
    const projectTitle = `E2E TypeScript Payments Engine ${runId}`;

    // Isolated browser contexts simulate two separate users logged in concurrently
    const clientContext = await browser.newContext();
    const freelancerContext = await browser.newContext();
    const clientPage = await clientContext.newPage();
    const freelancerPage = await freelancerContext.newPage();

    try {
      // 1. Register client & freelancer accounts
      await clientPage.goto('/register');
      await clientPage.fill('#name', 'Ananya Rao');
      await clientPage.fill('#reg-email', clientEmail);
      await clientPage.fill('#reg-password', 'StrongPass123!');
      await clientPage.selectOption('#role', 'client');
      await clientPage.getByRole('button', { name: 'Create account' }).click();
      await expect(clientPage).toHaveURL(/\/dashboard$/);
      await expect(clientPage.getByRole('link', { name: 'Post Project' })).toBeVisible();

      await freelancerPage.goto('/register');
      await freelancerPage.fill('#name', 'Rohan Shah');
      await freelancerPage.fill('#reg-email', freelancerEmail);
      await freelancerPage.fill('#reg-password', 'StrongPass123!');
      await freelancerPage.selectOption('#role', 'freelancer');
      await freelancerPage.getByRole('button', { name: 'Create account' }).click();
      await expect(freelancerPage).toHaveURL(/\/dashboard$/);

      // 2. Client posts a new project
      await clientPage.getByRole('link', { name: 'Post Project' }).click();
      await expect(clientPage).toHaveURL(/\/projects\/new$/);
      await clientPage.fill('#title', projectTitle);
      await clientPage.fill(
        '#description',
        'Build an audited milestone settlement module with MongoDB transactions and TypeScript verification.',
      );
      await clientPage.selectOption('#category', 'backend-api');
      await clientPage.getByRole('button', { name: 'TypeScript', exact: true }).click();
      await clientPage.fill('#budgetMinInr', '10000');
      await clientPage.fill('#budgetMaxInr', '20000');
      await clientPage.getByRole('button', { name: 'Publish project' }).click();

      await expect(clientPage).toHaveURL(/\/projects\/[a-f0-9]{24}$/);
      const projectUrl = clientPage.url();
      const projectId = projectUrl.split('/').pop()!;
      await expect(clientPage.getByRole('heading', { name: projectTitle })).toBeVisible();

      // 3. Freelancer discovers the project via Search and submits a proposal
      await freelancerPage.goto('/projects');
      await freelancerPage
        .getByPlaceholder('Search for projects, like a podcast or a website')
        .fill(runId);
      await freelancerPage.getByRole('button', { name: 'Search' }).click();

      const projectLink = freelancerPage.locator(`a[href="/projects/${projectId}"]`).first();
      await expect(projectLink).toBeVisible();
      await projectLink.click();
      await expect(freelancerPage).toHaveURL(new RegExp(`/projects/${projectId}$`));

      await freelancerPage.fill(
        '#coverLetter',
        'I have deep experience implementing idempotent ledger flows and Mongoose replica set transactions.',
      );
      await freelancerPage.fill('#bidInr', '12000');
      await freelancerPage.fill('#estimatedDays', '7');
      await freelancerPage.getByRole('button', { name: 'Send Proposal' }).click();
      await expect(freelancerPage.getByRole('heading', { name: 'Your Proposal' })).toBeVisible();

      // 4. Client reviews and accepts the proposal -> contract workspace
      await clientPage.reload();
      await expect(
        clientPage.getByText(
          'I have deep experience implementing idempotent ledger flows and Mongoose replica set transactions.',
        ),
      ).toBeVisible();
      await clientPage.getByRole('button', { name: 'Accept & Create Contract' }).click();
      await expect(clientPage.getByText('Proposal accepted and contract activated')).toBeVisible();

      const contractLink = clientPage.locator('a[href^="/contracts/"]').first();
      const contractHref = await contractLink.getAttribute('href');
      expect(contractHref).toMatch(/^\/contracts\/[a-f0-9]{24}$/);
      await contractLink.click();
      await expect(clientPage).toHaveURL(new RegExp(`${contractHref}$`));

      // 5. Client defines contract milestones (1 milestone defaulting to agreedInr)
      await expect(clientPage.getByText('Define Contract Milestones')).toBeVisible();
      await clientPage.getByRole('button', { name: 'Create Milestones' }).click();
      await expect(clientPage.getByText('Milestone 1 — Initial Delivery')).toBeVisible();

      // 6. Freelancer opens contract, submits deliverable
      await freelancerPage.goto(contractHref!);
      await expect(freelancerPage.getByText('Milestone 1 — Initial Delivery')).toBeVisible();
      await freelancerPage.getByRole('button', { name: 'Submit deliverable' }).click();
      await freelancerPage
        .locator('input[id^="deliv-url-"]')
        .fill('https://github.com/skillbridge/demo-deliverable/pull/1');
      await freelancerPage
        .locator('textarea[id^="deliv-notes-"]')
        .fill('Implemented milestone engine with full Vitest transaction tests.');
      await freelancerPage.getByRole('button', { name: 'Send for approval' }).click();
      await expect(
        freelancerPage.getByText('https://github.com/skillbridge/demo-deliverable/pull/1'),
      ).toBeVisible();

      // 7. Recover from a decline, top up, pay on mobile and reopen the receipt.
      await clientPage.reload();
      await clientPage.getByRole('button', { name: 'Approve milestone' }).click();
      await clientPage.getByRole('button', { name: 'Review payment' }).click();
      const dialog = clientPage.getByRole('dialog');
      await dialog.getByLabel('Demo outcome').selectOption('failure');
      await dialog.getByRole('button', { name: /Pay ₹/ }).click();
      await expect(dialog.getByText('Payment failed')).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await clientPage.getByRole('link', { name: 'All payments' }).click();
      await clientPage.getByRole('button', { name: 'Add demo funds' }).click();
      await dialog.getByLabel('Amount in rupees').fill('15000');
      await dialog.getByRole('button', { name: /Add ₹/ }).click();
      await expect(dialog.getByText('Demo funds added')).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await clientPage.setViewportSize({ width: 390, height: 844 });
      await expect(clientPage.getByRole('link', { name: 'Payments', exact: true })).toBeInViewport();
      await clientPage.getByRole('button', { name: 'Pay', exact: true }).click();
      await dialog.getByText('Wallet', { exact: true }).click();
      await expect(dialog.getByRole('button', { name: /Pay ₹/ })).toBeInViewport();
      await dialog.getByRole('button', { name: /Pay ₹/ }).click();
      await expect(dialog.getByText('Payment successful')).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Print receipt' })).toBeInViewport();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await clientPage.reload();
      await expect(clientPage.getByText('₹3,000.00', { exact: true })).toBeVisible();
      await clientPage.setViewportSize({ width: 1280, height: 720 });
      await clientPage.goto(contractHref!);
      const paymentPanel = clientPage.getByRole('region', { name: 'Contract payments' });
      await expect(paymentPanel.getByText('Paid in full')).toBeVisible();
      await paymentPanel.getByRole('button', { name: /Wallet.*Paid/ }).click();
      await expect(dialog.getByText('Payment timeline')).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();

      // 8. Realtime Socket.IO chat + read receipt between client and freelancer
      const chatInputClient = clientPage.getByPlaceholder('Write a message...');
      await expect(chatInputClient).toBeEnabled();
      const chatInputFreelancer = freelancerPage.getByPlaceholder('Write a message...');
      await expect(chatInputFreelancer).toBeEnabled();

      const chatBody = `Milestone approved and settled (${runId})`;
      await chatInputClient.fill(chatBody);
      await clientPage.getByRole('button', { name: 'Send', exact: true }).click();

      await expect(freelancerPage.getByText(chatBody)).toBeVisible();
      await expect(clientPage.getByText('Read', { exact: true }).first()).toBeVisible();
      await freelancerPage.getByRole('searchbox', { name: 'Search chat history' }).fill(runId);
      await expect(freelancerPage.getByText('1 match', { exact: true })).toBeVisible();
      await freelancerPage.getByRole('button', { name: 'Clear search' }).click();

      // 9. Client marks contract completed
      await clientPage.getByRole('button', { name: 'Complete Contract' }).click();
      await expect(clientPage.getByText('completed', { exact: true }).first()).toBeVisible();

      // A direct purchase creates its own contract, without requiring a bid.
      await freelancerPage.getByRole('link', { name: 'Gigs', exact: true }).click();
      await freelancerPage.getByRole('button', { name: 'New gig' }).click();
      const title = 'Design a dashboard ' + runId;
      await freelancerPage.getByLabel('Service title').fill(title);
      await freelancerPage.getByLabel('What will you deliver?').fill('A responsive dashboard with filters and charts.');
      await freelancerPage.locator('select[name=category]').selectOption('ui-ux-design');
      await freelancerPage.getByLabel('Price (₹)').fill('1250');
      await freelancerPage.getByRole('button', { name: 'Publish gig' }).click();
      await expect(freelancerPage.getByRole('heading', { name: title })).toBeVisible();
      await clientPage.goto('/gigs');
      await clientPage.getByRole('searchbox', { name: 'Search gigs' }).fill(runId);
      await clientPage.getByRole('article').filter({ hasText: title }).getByRole('button', { name: 'Review order' }).click();
      await clientPage.getByLabel('Your requirements').fill('Include monthly totals');
      await clientPage.getByRole('button', { name: /Place order/ }).click();
      await expect(clientPage.getByText('Include monthly totals')).toBeVisible();
      await freelancerPage.getByRole('link', { name: 'My orders' }).click();
      await expect(freelancerPage.getByText(title, { exact: true })).toBeVisible();
      await freelancerPage.getByRole('link', { name: 'Open contract' }).click();
      await expect(freelancerPage.getByRole('button', { name: 'Submit deliverable' })).toBeVisible();
      await freelancerPage.getByRole('button', { name: 'Submit deliverable' }).click();
      await freelancerPage.getByLabel('Deliverable URL').fill('https://example.com/dashboard');
      await freelancerPage.getByRole('button', { name: 'Send for approval' }).click();
      await expect(freelancerPage.getByText('https://example.com/dashboard')).toBeVisible();
      await clientPage.reload();
      await clientPage.getByRole('button', { name: 'Approve milestone' }).click();
      await clientPage.getByRole('button', { name: 'Review payment' }).click();
      await dialog.getByText('UPI', { exact: true }).click();
      await dialog.getByLabel('Demo outcome').selectOption('pending');
      await dialog.getByRole('button', { name: /Pay ₹/ }).click();
      await dialog.getByRole('button', { name: 'Confirm demo payment' }).click();
      await expect(dialog.getByText('Payment successful')).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await freelancerPage.goto('/payments');
      await expect(freelancerPage.getByText('₹13,250.00', { exact: true }).first()).toBeVisible();
      await expect(freelancerPage.getByRole('button', { name: /UPI.*Paid/ })).toBeVisible();
      await expect(freelancerPage.getByRole('button', { name: 'Add demo funds' })).toHaveCount(0);
    } finally {
      await clientContext.close();
      await freelancerContext.close();
    }
  });
});

test('a client can post and find an illustration project', async ({ page }) => {
  const id = Date.now().toString(36);
  const title = 'Illustrate a picture book ' + id;
  await page.goto('/register');
  await page.fill('#name', 'Shreya Rao');
  await page.fill('#reg-email', 'artist-' + id + '@example.com');
  await page.fill('#reg-password', 'StrongPass123!');
  await page.selectOption('#role', 'client');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'Post Project' }).click();
  await page.fill('#title', title);
  await page.fill('#description', 'I need a watercolour cover for a picture book about birds.');
  await page.selectOption('#category', 'graphic-design');
  await page.getByRole('button', { name: 'Illustration', exact: true }).click();
  await page.getByLabel('Search all skills').fill('proof');
  await page.getByRole('button', { name: 'Proofreading', exact: true }).click();
  await page.getByRole('button', { name: 'Publish project' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.goto('/projects');
  await page.getByLabel('Category filter').selectOption('graphic-design');
  await page.getByTitle('Toggle skill, budget, and deadline filters').click();
  await page.getByRole('button', { name: 'Illustration', exact: true }).click();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
});
