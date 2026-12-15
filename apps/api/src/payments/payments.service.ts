import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import {
  CreditSource,
  PlatformInvoiceStatus,
  PlatformPaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CommunicationGateway } from '../communication/gateways/communication.gateway';
import { BillingService } from '../subscriptions/billing.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  MOMO_PROVIDERS,
  MomoProviderCode,
  NormalizedTransaction,
  PaystackClient,
} from './paystack.client';
import {
  PLATFORM_CURRENCY,
  formatGhs,
  fromPesewas,
  resolvePesewas,
  toPesewas,
} from '../common/utils/money';

export interface InitiatePaymentInput {
  invoiceId?: string;
  planId?: string;
  email: string;
  momoNumber: string;
  momoProvider: MomoProviderCode;
}

const PENDING_PAYMENT_WINDOW_MS = 30 * 60 * 1000;

function normalizeGhanaMomoNumber(input: string) {
  const digits = String(input || '').replace(/[^\d+]/g, '');
  let national = digits;

  if (digits.startsWith('+233')) national = `0${digits.slice(4)}`;
  else if (digits.startsWith('233')) national = `0${digits.slice(3)}`;
  else if (digits.startsWith('0')) national = digits;
  else if (digits.length === 9) national = `0${digits}`;

  if (!/^0\d{9}$/.test(national)) {
    throw new BadRequestException(
      'Enter a valid Ghana Mobile Money number, for example 0241234567.',
    );
  }

  return { local: national, e164: `+233${national.slice(1)}` };
}

function safeEmail(input: string) {
  const email = String(input || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('Enter the email address registered with the school.');
  }
  return email;
}

function paymentReference(schoolId: string) {
  return `SCH-${schoolId.slice(0, 8).toUpperCase()}-${Date.now()}-${randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly paystack: PaystackClient,
    private readonly billing: BillingService,
    private readonly subscriptions: SubscriptionsService,
    private readonly realtime: CommunicationGateway,
  ) {}

  private buildBillingPayload(
    schoolId: string,
    input: {
      eventType: string;
      payment?: any;
      invoice?: any;
      subscription?: any;
      paymentStatus?: string;
      reason?: string | null;
    },
  ) {
    const payment = input.payment;
    const invoice = input.invoice;
    const subscription = input.subscription;
    const plan = subscription?.plan;
    return {
      schoolId,
      eventType: input.eventType,
      paymentReference: payment?.paymentReference ?? null,
      paymentStatus: input.paymentStatus ?? payment?.status ?? null,
      amountPesewas: payment
        ? resolvePesewas(payment.amountPesewas, payment.amount)
        : null,
      amount: payment
        ? fromPesewas(resolvePesewas(payment.amountPesewas, payment.amount))
        : null,
      currency: PLATFORM_CURRENCY,
      invoiceId: invoice?.id ?? payment?.invoiceId ?? null,
      invoiceNumber: invoice?.invoiceNumber ?? null,
      invoiceStatus: invoice?.status ?? null,
      subscriptionId: subscription?.id ?? payment?.subscriptionId ?? null,
      subscriptionStatus: subscription?.status ?? null,
      planId: subscription?.planId ?? plan?.id ?? null,
      planName: plan?.name ?? subscription?.planName ?? null,
      planCode: plan?.code ?? subscription?.planCode ?? null,
      currentPeriodStart: subscription?.currentPeriodStart ?? null,
      currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
      scheduledPlanId: subscription?.scheduledPlanId ?? null,
      scheduledChangeKind: subscription?.scheduledChangeKind ?? null,
      failureReason: input.reason ?? payment?.failureReason ?? null,
      timestamp: new Date().toISOString(),
    };
  }

  private publishBillingUpdate(
    schoolId: string,
    payload: Record<string, any>,
    notification?: { type: 'success' | 'error' | 'warning' | 'info'; title: string; message: string },
  ) {
    if (!this.realtime || !schoolId) return;
    try {
      this.realtime.broadcastToSchool(schoolId, 'billing.updated', payload);
      this.realtime.broadcastToSchool(schoolId, 'subscription.updated', payload);
      this.realtime.broadcastToPlatform('platform.billing.updated', payload);
      this.realtime.broadcastToPlatform('platform.subscription.updated', payload);
      if (payload.paymentStatus || payload.paymentReference) {
        this.realtime.broadcastToPlatform('platform.payment.updated', payload);
      }
      if (notification) {
        this.realtime.broadcastToSchool(schoolId, 'subscription.notification', {
          ...notification,
          payload,
        });
      }
    } catch (error: any) {
      this.logger.warn(`Realtime billing broadcast failed: ${error?.message || error}`);
    }
  }

  getGatewayStatus() {
    return this.paystack.getPublicStatus();
  }

  getMomoProviders() {
    return Object.values(MOMO_PROVIDERS).map((provider) => ({
      code: provider.code,
      label: provider.label,
    }));
  }

  async initiate(schoolId: string, actorId: string, input: InitiatePaymentInput) {
    const email = safeEmail(input.email);
    const momo = normalizeGhanaMomoNumber(input.momoNumber);
    if (!MOMO_PROVIDERS[input.momoProvider]) {
      throw new BadRequestException('Select MTN, Telecel or AT Money.');
    }

    const invoice = await this.resolveInvoice(schoolId, actorId, input);
    const closedInvoiceStatuses = new Set<PlatformInvoiceStatus>([
      PlatformInvoiceStatus.PAID,
      PlatformInvoiceStatus.VOID,
      PlatformInvoiceStatus.CANCELLED,
    ]);
    if (closedInvoiceStatuses.has(invoice.status as PlatformInvoiceStatus)) {
      throw new BadRequestException(
        `Invoice ${invoice.invoiceNumber} is ${invoice.status.toLowerCase()} and cannot be paid.`,
      );
    }
    if (String(invoice.currency).toUpperCase() !== PLATFORM_CURRENCY) {
      throw new BadRequestException('Only GHS invoices can be paid through Mobile Money.');
    }

    const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
    const paidPesewas = resolvePesewas(invoice.paidPesewas, 0);
    const outstandingPesewas = totalPesewas - paidPesewas;

    if (outstandingPesewas <= 0) {
      throw new BadRequestException('This invoice is already fully paid.');
    }

    // Reuse a live checkout attempt for the same invoice instead of creating a
    // second pending transaction. Paystack references are single-use.
    const existing = await this.prisma.platformPayment.findFirst({
      where: {
        invoiceId: invoice.id,
        schoolId,
        status: { in: [PlatformPaymentStatus.PENDING, PlatformPaymentStatus.PROCESSING] },
        createdAt: { gte: new Date(Date.now() - PENDING_PAYMENT_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return {
        reference: existing.paymentReference,
        status: existing.status,
        simulated: existing.mode === 'SIMULATED',
        displayText:
          'A Mobile Money request is already waiting for authorisation. Approve it on your phone, then verify.',
        authorizationUrl: null,
        payment: this.serializePayment(existing),
        reused: true,
      };
    }

    const config = this.paystack.getConfig();
    const reference = paymentReference(schoolId);
    const mode = config.simulator ? 'SIMULATED' : config.mode.toUpperCase();

    const payment = await this.prisma.platformPayment.create({
      data: {
        schoolId,
        subscriptionId: invoice.subscriptionId,
        invoiceId: invoice.id,
        provider: 'PAYSTACK',
        paymentReference: reference,
        amount: fromPesewas(outstandingPesewas),
        amountPesewas: outstandingPesewas,
        currency: PLATFORM_CURRENCY,
        status: PlatformPaymentStatus.PENDING,
        mode,
        channel: 'mobile_money',
        momoProvider: input.momoProvider,
        momoNumber: momo.e164,
        payerEmail: email,
        initiatedBy: actorId,
      },
    });

    let charge: Awaited<ReturnType<PaystackClient['chargeMobileMoney']>>;
    try {
      charge = await this.paystack.chargeMobileMoney({
        email,
        amountPesewas: outstandingPesewas,
        reference,
        phone: momo.local,
        provider: input.momoProvider,
        metadata: {
          school_id: schoolId,
          invoice_id: invoice.id,
          invoice_number: invoice.invoiceNumber,
          subscription_id: invoice.subscriptionId,
          payment_reference: reference,
        },
      });
    } catch (error: any) {
      await this.prisma.platformPayment.update({
        where: { id: payment.id },
        data: {
          status: PlatformPaymentStatus.FAILED,
          failureReason: String(error?.message || 'Paystack could not start the payment.'),
        },
      });
      await this.audit.log({
        userId: actorId,
        schoolId,
        action: 'PLATFORM_PAYMENT_INITIATION_FAILED',
        module: 'BILLING',
        resourceId: payment.id,
        metadata: { reference, invoiceNumber: invoice.invoiceNumber },
      });
      throw error;
    }

    const updated = await this.prisma.platformPayment.update({
      where: { id: payment.id },
      data: {
        status: PlatformPaymentStatus.PROCESSING,
        externalReference: charge.raw?.id != null ? String(charge.raw.id) : null,
        gatewayResponse: this.sanitizeGateway(charge.raw) as Prisma.InputJsonValue,
      },
    });

    await this.audit.log({
      userId: actorId,
      schoolId,
      action: 'PLATFORM_PAYMENT_INITIATED',
      module: 'BILLING',
      resourceId: payment.id,
      metadata: {
        reference,
        invoiceNumber: invoice.invoiceNumber,
        amountPesewas: outstandingPesewas,
        currency: PLATFORM_CURRENCY,
        momoProvider: input.momoProvider,
        mode,
        simulated: charge.simulated,
      },
    });

    return {
      reference,
      status: updated.status,
      simulated: charge.simulated,
      displayText: charge.displayText,
      authorizationUrl: charge.authorizationUrl,
      payment: this.serializePayment(updated),
      reused: false,
    };
  }

  async verify(schoolId: string, reference: string, actorId: string) {
    const payment = await this.prisma.platformPayment.findFirst({
      where: { paymentReference: reference, schoolId },
      include: {
        invoice: true,
        subscription: { include: { plan: true, pricing: true } },
      },
    });
    if (!payment) {
      throw new NotFoundException('Payment reference not found for this school.');
    }

    if (payment.status === PlatformPaymentStatus.SUCCESS) {
      return {
        status: 'success',
        alreadyVerified: true,
        payment: this.serializePayment(payment),
        invoice: this.serializeInvoice(payment.invoice),
        subscription: this.serializeSubscription(payment.subscription),
      };
    }

    if (payment.mode === 'SIMULATED') {
      throw new BadRequestException(
        'This is a simulated payment. Complete it from Developer Mode, then verify again.',
      );
    }

    const transaction = await this.paystack.verifyTransaction(reference);
    return this.applyVerification(payment, transaction, actorId, 'VERIFY');
  }

  /**
   * Central activation gate. Every path (redirect verification, webhook,
   * developer simulator) goes through here, and nothing is activated until the
   * reference, amount, currency, invoice and tenant all match.
   */
  private async applyVerification(
    payment: any,
    transaction: NormalizedTransaction,
    actorId: string | null,
    source: 'VERIFY' | 'WEBHOOK' | 'SIMULATOR',
  ) {
    // A retried webhook, duplicate simulator tap or double verify must not try to
    // settle an invoice twice. The first successful verification is final.
    if (payment.status === PlatformPaymentStatus.SUCCESS) {
      return {
        status: 'success',
        alreadyVerified: true,
        payment: this.serializePayment(payment),
        invoice: this.serializeInvoice(payment.invoice),
        subscription: this.serializeSubscription(payment.subscription),
      };
    }

    if (transaction.reference !== payment.paymentReference) {
      await this.failPayment(
        payment,
        'Verified reference does not match the initiated payment.',
        transaction,
        actorId,
      );
      throw new BadRequestException('Payment reference mismatch.');
    }

    if (transaction.currency !== PLATFORM_CURRENCY) {
      await this.failPayment(
        payment,
        `Gateway returned ${transaction.currency || 'an unknown currency'} instead of GHS.`,
        transaction,
        actorId,
      );
      throw new BadRequestException('Payment currency must be GHS.');
    }

    if (transaction.amountPesewas !== payment.amountPesewas) {
      await this.failPayment(
        payment,
        `Gateway amount ${transaction.amountPesewas} pesewas does not match the initiated ${payment.amountPesewas} pesewas.`,
        transaction,
        actorId,
      );
      throw new BadRequestException('Payment amount does not match the invoice.');
    }

    if (!transaction.success) {
      const terminal = ['failed', 'abandoned', 'reversed'].includes(transaction.status);
      const updated = await this.prisma.platformPayment.update({
        where: { id: payment.id },
        data: {
          status: terminal
            ? transaction.status === 'abandoned'
              ? PlatformPaymentStatus.CANCELLED
              : PlatformPaymentStatus.FAILED
            : PlatformPaymentStatus.PROCESSING,
          failureReason:
            transaction.gatewayResponse ||
            transaction.gatewayMessage ||
            `Paystack reported ${transaction.status}.`,
          gatewayResponse: this.sanitizeTransaction(transaction) as Prisma.InputJsonValue,
        },
      });
      await this.audit.log({
        userId: actorId || undefined,
        schoolId: payment.schoolId,
        action: 'PLATFORM_PAYMENT_NOT_SUCCESSFUL',
        module: 'BILLING',
        resourceId: payment.id,
        metadata: { reference: payment.paymentReference, status: transaction.status, source },
      });
      this.publishBillingUpdate(
        payment.schoolId,
        this.buildBillingPayload(payment.schoolId, {
          eventType: terminal ? 'PAYMENT_FAILED' : 'PAYMENT_PENDING',
          payment: updated,
          invoice: payment.invoice,
          subscription: payment.subscription,
          paymentStatus: updated.status,
          reason: updated.failureReason,
        }),
        terminal
          ? {
              type: 'error',
              title: 'Mobile Money payment failed',
              message:
                updated.failureReason ||
                'The payment was not completed. You can retry from Subscription & Billing.',
            }
          : undefined,
      );
      return {
        status: transaction.status,
        payment: this.serializePayment(updated),
        invoice: this.serializeInvoice(payment.invoice),
        subscription: this.serializeSubscription(payment.subscription),
      };
    }

    if (process.env.NODE_ENV === 'production' && payment.mode !== 'LIVE') {
      await this.failPayment(
        payment,
        'Test or simulated payments cannot activate production subscriptions.',
        transaction,
        actorId,
      );
      throw new ForbiddenException(
        'Test-mode payments cannot activate production subscriptions.',
      );
    }

    const invoice = payment.invoice;
    if (!invoice || invoice.schoolId !== payment.schoolId) {
      await this.failPayment(payment, 'Invoice does not belong to this school.', transaction, actorId);
      throw new BadRequestException('Payment does not belong to the correct school.');
    }
    if (invoice.subscriptionId !== payment.subscriptionId) {
      await this.failPayment(payment, 'Invoice/subscription mismatch.', transaction, actorId);
      throw new BadRequestException('Payment does not belong to the correct subscription.');
    }
    if (String(invoice.currency).toUpperCase() !== PLATFORM_CURRENCY) {
      await this.failPayment(payment, 'Invoice is not denominated in GHS.', transaction, actorId);
      throw new BadRequestException('Invoice must be denominated in GHS.');
    }

    const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
    const alreadyPaidPesewas = resolvePesewas(invoice.paidPesewas, 0);
    const outstandingPesewas = totalPesewas - alreadyPaidPesewas;

    if (outstandingPesewas <= 0) {
      await this.failPayment(
        payment,
        'Invoice was already settled before this payment was verified.',
        transaction,
        actorId,
      );
      throw new BadRequestException('This invoice is already paid.');
    }

    if (payment.amountPesewas < outstandingPesewas) {
      await this.failPayment(
        payment,
        'Verified amount is lower than the outstanding invoice balance.',
        transaction,
        actorId,
      );
      throw new BadRequestException('Payment does not cover the invoice balance.');
    }

    const now = new Date();
    const appliedPesewas = Math.min(payment.amountPesewas, outstandingPesewas);
    const excessPesewas = payment.amountPesewas - appliedPesewas;

    const result: any = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.platformPayment.updateMany({
        where: { id: payment.id, status: { not: PlatformPaymentStatus.SUCCESS } },
        data: {
          status: PlatformPaymentStatus.SUCCESS,
          verifiedAt: now,
          paymentDate: transaction.paidAt || now,
          externalReference: transaction.transactionId || payment.externalReference,
          authorizationCode: transaction.authorizationCode || null,
          gatewayResponse: this.sanitizeTransaction(transaction) as Prisma.InputJsonValue,
          verifiedAmountPesewas: transaction.amountPesewas,
          verifiedCurrency: transaction.currency,
          channel: transaction.channel || payment.channel || 'mobile_money',
          failureReason: null,
        },
      });

      // A concurrent webhook/verification already activated this payment.
      if (claimed.count === 0) {
        const settled = await tx.platformPayment.findUnique({
          where: { id: payment.id },
          include: { invoice: true, subscription: { include: { plan: true, pricing: true } } },
        });
        return { duplicate: true, payment: settled };
      }

      const freshInvoice = await tx.platformInvoice.findUnique({
        where: { id: invoice.id },
      });
      if (!freshInvoice) throw new NotFoundException('Invoice not found during activation.');

      const nextPaidPesewas = resolvePesewas(freshInvoice.paidPesewas, 0) + appliedPesewas;
      const invoicePaid = nextPaidPesewas >= totalPesewas;

      const updatedInvoice = await tx.platformInvoice.update({
        where: { id: freshInvoice.id },
        data: {
          paidPesewas: nextPaidPesewas,
          status: invoicePaid
            ? PlatformInvoiceStatus.PAID
            : PlatformInvoiceStatus.ISSUED,
        },
      });

      if (excessPesewas > 0) {
        await tx.subscriptionCredit.create({
          data: {
            schoolId: payment.schoolId,
            subscriptionId: payment.subscriptionId,
            amount: fromPesewas(excessPesewas),
            amountPesewas: excessPesewas,
            currency: PLATFORM_CURRENCY,
            source: CreditSource.REFUND_CREDIT,
            remainingAmount: fromPesewas(excessPesewas),
            remainingPesewas: excessPesewas,
            reason: `Overpayment on invoice ${freshInvoice.invoiceNumber}`,
          },
        });
      }

      const subscription = payment.subscription;
      const pricing = subscription.pricing;
      const periodStart =
        freshInvoice.billingPeriodStart || subscription.currentPeriodStart || now;
      const periodEnd =
        freshInvoice.billingPeriodEnd ||
        this.billing.calculateNextBillingDate(periodStart, pricing.interval);

      const renewal =
        subscription.currentPeriodEnd != null &&
        periodStart.getTime() >= subscription.currentPeriodEnd.getTime() - 60_000;
      const planChange = Boolean(subscription.scheduledPricingId) && !renewal;

      const targetPlanId =
        renewal || planChange
          ? subscription.scheduledPlanId || subscription.planId
          : subscription.planId;
      const targetPricingId =
        renewal || planChange
          ? subscription.scheduledPricingId || subscription.pricingId
          : subscription.pricingId;

      const targetPlan =
        targetPlanId !== subscription.planId
          ? await tx.subscriptionPlan.findUnique({ where: { id: targetPlanId } })
          : subscription.plan;

      const updatedSubscription = await tx.schoolSubscription.update({
        where: { id: subscription.id },
        data: {
          planId: targetPlanId,
          pricingId: targetPricingId,
          status: SubscriptionStatus.ACTIVE,
          startDate: subscription.startDate || now,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          trialStart: null,
          trialEnd: null,
          suspendedAt: null,
          endedAt: null,
          cancelledAt: null,
          cancellationReason: null,
          autoRenew: true,
          gracePeriodDays:
            targetPlan?.gracePeriodDays ?? subscription.gracePeriodDays ?? null,
          lastReminderAt: null,
          reminderStage: null,
          ...(renewal || planChange
            ? {
                scheduledPlanId: null,
                scheduledPricingId: null,
                scheduledChangeKind: null,
              }
            : {}),
        },
        include: { plan: true, pricing: true },
      });

      await this.audit.log(
        {
          userId: actorId || undefined,
          schoolId: payment.schoolId,
          action: 'PLATFORM_PAYMENT_VERIFIED',
          module: 'BILLING',
          resourceId: payment.id,
          metadata: {
            reference: payment.paymentReference,
            invoiceNumber: freshInvoice.invoiceNumber,
            amountPesewas: payment.amountPesewas,
            appliedPesewas,
            excessPesewas,
            currency: PLATFORM_CURRENCY,
            source,
            mode: payment.mode,
            channel: transaction.channel,
            gatewayStatus: transaction.status,
          },
        },
        tx,
      );

      await this.audit.log(
        {
          userId: actorId || undefined,
          schoolId: payment.schoolId,
          action: 'SUBSCRIPTION_ACTIVATED_BY_PAYMENT',
          module: 'BILLING',
          resourceId: updatedSubscription.id,
          metadata: {
            planId: targetPlanId,
            pricingId: targetPricingId,
            periodStart,
            periodEnd,
            invoiceNumber: freshInvoice.invoiceNumber,
          },
        },
        tx,
      );

      const finalPayment = await tx.platformPayment.findUnique({
        where: { id: payment.id },
      });

      return {
        duplicate: false,
        payment: finalPayment,
        invoice: updatedInvoice,
        subscription: updatedSubscription,
      };
    });

    if (result.duplicate) {
      return {
        status: 'success',
        alreadyVerified: true,
        payment: this.serializePayment(result.payment),
        invoice: this.serializeInvoice((result.payment as any)?.invoice),
        subscription: this.serializeSubscription((result.payment as any)?.subscription),
      };
    }

    const planName = result.subscription?.plan?.name || 'subscription';
    this.publishBillingUpdate(
      payment.schoolId,
      this.buildBillingPayload(payment.schoolId, {
        eventType: 'PAYMENT_SUCCESS',
        payment: result.payment,
        invoice: result.invoice,
        subscription: result.subscription,
        paymentStatus: 'SUCCESS',
      }),
      {
        type: 'success',
        title: 'Payment confirmed',
        message: `Payment of ${formatGhs(payment.amountPesewas)} was verified. Your ${planName} plan is active.`,
      },
    );

    return {
      status: 'success',
      alreadyVerified: false,
      payment: this.serializePayment(result.payment),
      invoice: this.serializeInvoice(result.invoice),
      subscription: this.serializeSubscription(result.subscription),
    };
  }

  private async failPayment(
    payment: any,
    reason: string,
    transaction: NormalizedTransaction | null,
    actorId: string | null,
  ) {
    await this.prisma.platformPayment.updateMany({
      where: { id: payment.id, status: { not: PlatformPaymentStatus.SUCCESS } },
      data: {
        status: PlatformPaymentStatus.FAILED,
        failureReason: reason,
        ...(transaction
          ? { gatewayResponse: this.sanitizeTransaction(transaction) as Prisma.InputJsonValue }
          : {}),
      },
    });
    await this.audit.log({
      userId: actorId || undefined,
      schoolId: payment.schoolId,
      action: 'PLATFORM_PAYMENT_REJECTED',
      module: 'BILLING',
      resourceId: payment.id,
      metadata: { reference: payment.paymentReference, reason },
    });
    this.publishBillingUpdate(
      payment.schoolId,
      this.buildBillingPayload(payment.schoolId, {
        eventType: 'PAYMENT_FAILED',
        payment: { ...payment, status: PlatformPaymentStatus.FAILED, failureReason: reason },
        invoice: payment.invoice,
        subscription: payment.subscription,
        paymentStatus: PlatformPaymentStatus.FAILED,
        reason,
      }),
      {
        type: 'error',
        title: 'Payment verification failed',
        message: reason,
      },
    );
  }

  async handleWebhook(
    rawBody: Buffer | string | undefined,
    signature: string | undefined,
  ) {
    if (!rawBody) throw new BadRequestException('Missing webhook body.');
    if (!this.paystack.verifyWebhookSignature(rawBody, signature)) {
      this.logger.warn('Rejected Paystack webhook with an invalid signature.');
      throw new UnauthorizedException('Invalid Paystack webhook signature.');
    }

    let event: any;
    try {
      event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody);
    } catch {
      throw new BadRequestException('Invalid webhook JSON.');
    }

    const eventType = String(event?.event || 'unknown');
    const data = event?.data || {};
    const reference = data?.reference ? String(data.reference) : null;
    const eventId = `${eventType}:${
      data?.id != null
        ? String(data.id)
        : reference || createHash('sha256').update(rawBody as any).digest('hex')
    }`;

    let webhookEvent: any;
    try {
      webhookEvent = await this.prisma.paymentWebhookEvent.create({
        data: {
          eventId,
          eventType,
          reference,
          payload: event as Prisma.InputJsonValue,
          signatureValid: true,
          status: 'RECEIVED',
        },
      });
    } catch (error: any) {
      if (error?.code !== 'P2002') throw error;
      const existing = await this.prisma.paymentWebhookEvent.findUnique({
        where: { eventId },
      });
      if (!existing) throw error;
      if (existing.status === 'PROCESSED') {
        return { received: true, duplicate: true, status: 'PROCESSED' };
      }
      // A previous attempt failed before completing. Safe to retry.
      webhookEvent = await this.prisma.paymentWebhookEvent.update({
        where: { id: existing.id },
        data: { status: 'RECEIVED', error: null },
      });
    }

    try {
      if (eventType !== 'charge.success') {
        await this.prisma.paymentWebhookEvent.update({
          where: { id: webhookEvent.id },
          data: { status: 'IGNORED', processedAt: new Date() },
        });
        return { received: true, status: 'IGNORED' };
      }

      if (!reference) {
        await this.prisma.paymentWebhookEvent.update({
          where: { id: webhookEvent.id },
          data: { status: 'UNMATCHED', error: 'Missing reference', processedAt: new Date() },
        });
        return { received: true, status: 'UNMATCHED' };
      }

      const payment = await this.prisma.platformPayment.findUnique({
        where: { paymentReference: reference },
        include: {
          invoice: true,
          subscription: { include: { plan: true, pricing: true } },
        },
      });

      if (!payment) {
        await this.prisma.paymentWebhookEvent.update({
          where: { id: webhookEvent.id },
          data: {
            status: 'UNMATCHED',
            error: 'No local payment for this reference',
            processedAt: new Date(),
          },
        });
        return { received: true, status: 'UNMATCHED' };
      }

      if (payment.mode === 'SIMULATED') {
        await this.prisma.paymentWebhookEvent.update({
          where: { id: webhookEvent.id },
          data: {
            status: 'IGNORED',
            error: 'Simulated payments never accept real webhooks',
            processedAt: new Date(),
          },
        });
        return { received: true, status: 'IGNORED' };
      }

      // Never trust the webhook body alone: confirm with the gateway.
      const transaction = await this.paystack.verifyTransaction(reference);
      await this.applyVerification(payment, transaction, null, 'WEBHOOK');

      await this.prisma.paymentWebhookEvent.update({
        where: { id: webhookEvent.id },
        data: { status: 'PROCESSED', processedAt: new Date(), error: null },
      });
      return { received: true, status: 'PROCESSED' };
    } catch (error: any) {
      const message = String(error?.message || 'Webhook processing failed').slice(0, 500);
      await this.prisma.paymentWebhookEvent
        .update({
          where: { id: webhookEvent.id },
          data: { status: 'FAILED', error: message, processedAt: new Date() },
        })
        .catch(() => undefined);
      // Validation failures are terminal; transport failures are retried.
      if (error?.status && Number(error.status) < 500) {
        return { received: true, status: 'FAILED' };
      }
      throw error;
    }
  }

  /** Developer-mode only. Never available in production. */
  async simulate(reference: string, outcome: 'success' | 'failed', actorId: string) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Payment simulation is disabled in production.');
    }

    const payment = await this.prisma.platformPayment.findUnique({
      where: { paymentReference: reference },
      include: {
        invoice: true,
        subscription: { include: { plan: true, pricing: true } },
      },
    });
    if (!payment) throw new NotFoundException('Payment reference not found.');
    if (payment.mode !== 'SIMULATED') {
      throw new BadRequestException(
        'Only local simulator payments can be simulated. Real Paystack test/live payments must be verified by Paystack.',
      );
    }

    if (outcome === 'failed') {
      await this.prisma.platformPayment.update({
        where: { id: payment.id },
        data: {
          status: PlatformPaymentStatus.FAILED,
          failureReason: 'Simulated Mobile Money decline (developer mode).',
        },
      });
      await this.audit.log({
        userId: actorId,
        schoolId: payment.schoolId,
        action: 'PLATFORM_PAYMENT_SIMULATED_FAILED',
        module: 'BILLING',
        resourceId: payment.id,
        metadata: { reference },
      });
      this.publishBillingUpdate(
        payment.schoolId,
        this.buildBillingPayload(payment.schoolId, {
          eventType: 'PAYMENT_FAILED',
          payment: {
            ...payment,
            status: PlatformPaymentStatus.FAILED,
            failureReason: 'Simulated Mobile Money decline (developer mode).',
          },
          invoice: payment.invoice,
          subscription: payment.subscription,
          paymentStatus: PlatformPaymentStatus.FAILED,
          reason: 'Simulated Mobile Money decline (developer mode).',
        }),
        {
          type: 'error',
          title: 'Mobile Money payment failed',
          message: 'The simulated payment was declined. You can retry payment.',
        },
      );
      return { status: 'failed', reference };
    }

    const transaction: NormalizedTransaction = {
      success: true,
      status: 'success',
      amountPesewas: payment.amountPesewas,
      currency: PLATFORM_CURRENCY,
      channel: 'mobile_money',
      reference: payment.paymentReference,
      gatewayResponse: 'Approved (local simulator)',
      gatewayMessage: 'Simulated successful Mobile Money payment',
      paidAt: new Date(),
      transactionId: `sim_${payment.paymentReference}`,
      authorizationCode: null,
      authorization: { simulated: true, provider: payment.momoProvider },
    };

    const result = await this.applyVerification(payment, transaction, actorId, 'SIMULATOR');
    await this.audit.log({
      userId: actorId,
      schoolId: payment.schoolId,
      action: 'PLATFORM_PAYMENT_SIMULATED_SUCCESS',
      module: 'BILLING',
      resourceId: payment.id,
      metadata: { reference, amountPesewas: payment.amountPesewas },
    });
    return { status: 'success', reference, ...result };
  }

  async listSchoolPayments(schoolId: string) {
    const payments = await this.prisma.platformPayment.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        invoice: { select: { id: true, invoiceNumber: true, status: true } },
      },
    });
    return payments.map((payment) => this.serializePayment(payment));
  }

  async listSchoolInvoices(schoolId: string) {
    const invoices = await this.prisma.platformInvoice.findMany({
      where: { schoolId },
      orderBy: { issueDate: 'desc' },
      take: 50,
      include: {
        payments: { orderBy: { createdAt: 'desc' } },
        subscription: { include: { plan: { select: { id: true, name: true, code: true } } } },
      },
    });
    return invoices.map((invoice) => this.serializeInvoice(invoice));
  }

  async getInvoiceDetail(schoolId: string, invoiceId: string) {
    const invoice = await this.prisma.platformInvoice.findFirst({
      where: { id: invoiceId, schoolId },
      include: {
        payments: { orderBy: { createdAt: 'desc' } },
        school: { select: { id: true, name: true, code: true, email: true, address: true } },
        subscription: {
          include: {
            plan: { select: { id: true, name: true, code: true, description: true } },
          },
        },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    return {
      ...this.serializeInvoice(invoice),
      school: invoice.school,
      plan: invoice.subscription?.plan || null,
      receipt:
        invoice.status === PlatformInvoiceStatus.PAID
          ? {
              number: invoice.invoiceNumber.replace(/^PLAT-/, 'RCPT-'),
              paidPesewas: resolvePesewas(invoice.paidPesewas, 0),
              issuedAt: invoice.updatedAt,
            }
          : null,
    };
  }

  private async resolveInvoice(
    schoolId: string,
    actorId: string,
    input: InitiatePaymentInput,
  ) {
    if (input.invoiceId) {
      const invoice = await this.prisma.platformInvoice.findFirst({
        where: { id: input.invoiceId, schoolId },
        include: {
          subscription: { include: { plan: true, pricing: true } },
        },
      });
      if (!invoice) throw new NotFoundException('Invoice not found for this school.');
      return invoice;
    }

    if (input.planId) {
      await this.subscriptions.subscribe(schoolId, input.planId, actorId);
    }

    const subscription = await this.prisma.schoolSubscription.findUnique({
      where: { schoolId },
      select: { id: true },
    });
    if (!subscription) {
      throw new BadRequestException('Select a subscription plan before paying.');
    }

    const invoice = await this.prisma.platformInvoice.findFirst({
      where: {
        schoolId,
        subscriptionId: subscription.id,
        status: {
          in: [
            PlatformInvoiceStatus.ISSUED,
            PlatformInvoiceStatus.OVERDUE,
            PlatformInvoiceStatus.DRAFT,
          ],
        },
      },
      orderBy: { issueDate: 'asc' },
      include: {
        subscription: { include: { plan: true, pricing: true } },
      },
    });
    if (!invoice) {
      throw new BadRequestException(
        'There is no open invoice to pay. Renew or choose a plan first.',
      );
    }
    return invoice;
  }

  private serializePayment(payment: any) {
    if (!payment) return null;
    return {
      id: payment.id,
      reference: payment.paymentReference,
      provider: payment.provider,
      status: payment.status,
      mode: payment.mode,
      channel: payment.channel,
      momoProvider: payment.momoProvider,
      momoNumber: payment.momoNumber,
      payerEmail: payment.payerEmail,
      amountPesewas: payment.amountPesewas,
      amount: fromPesewas(payment.amountPesewas || toPesewas(payment.amount)),
      currency: payment.currency,
      invoiceId: payment.invoiceId,
      invoiceNumber: payment.invoice?.invoiceNumber || null,
      subscriptionId: payment.subscriptionId,
      verifiedAmountPesewas: payment.verifiedAmountPesewas,
      verifiedCurrency: payment.verifiedCurrency,
      failureReason: payment.failureReason,
      paymentDate: payment.paymentDate,
      verifiedAt: payment.verifiedAt,
      createdAt: payment.createdAt,
    };
  }

  private serializeInvoice(invoice: any) {
    if (!invoice) return null;
    const totalPesewas = resolvePesewas(invoice.totalPesewas, invoice.total);
    const paidPesewas = resolvePesewas(invoice.paidPesewas, 0);
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      description: invoice.description,
      status: invoice.status,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      billingPeriodStart: invoice.billingPeriodStart,
      billingPeriodEnd: invoice.billingPeriodEnd,
      subtotalPesewas: resolvePesewas(invoice.subtotalPesewas, invoice.subtotal),
      discountPesewas: resolvePesewas(invoice.discountPesewas, invoice.discount),
      taxPesewas: resolvePesewas(invoice.taxPesewas, invoice.tax),
      totalPesewas,
      paidPesewas,
      outstandingPesewas: Math.max(0, totalPesewas - paidPesewas),
      total: fromPesewas(totalPesewas),
      currency: invoice.currency,
      planName: invoice.subscription?.plan?.name || null,
      payments: Array.isArray(invoice.payments)
        ? invoice.payments.map((payment: any) => this.serializePayment(payment))
        : undefined,
      subscriptionId: invoice.subscriptionId,
    };
  }

  private serializeSubscription(subscription: any) {
    if (!subscription) return null;
    return {
      id: subscription.id,
      planId: subscription.planId,
      pricingId: subscription.pricingId,
      status: subscription.status,
      startDate: subscription.startDate,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      trialEnd: subscription.trialEnd,
      autoRenew: subscription.autoRenew,
      plan: subscription.plan,
      pricing: subscription.pricing
        ? {
            ...subscription.pricing,
            amountPesewas: subscription.pricing.amountPesewas,
            amount: fromPesewas(
              subscription.pricing.amountPesewas ||
                toPesewas(subscription.pricing.amount),
            ),
          }
        : null,
    };
  }

  private sanitizeGateway(raw: any) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      id: raw.id ?? null,
      status: raw.status ?? null,
      message: raw.message ?? null,
      gateway_response: raw.gateway_response ?? null,
      display_text: raw.display_text ?? null,
      channel: raw.channel ?? null,
      currency: raw.currency ?? null,
      amount: raw.amount ?? null,
      paid_at: raw.paid_at ?? null,
      reference: raw.reference ?? null,
    };
  }

  private sanitizeTransaction(transaction: NormalizedTransaction) {
    return {
      status: transaction.status,
      gateway_response: transaction.gatewayResponse,
      message: transaction.gatewayMessage,
      channel: transaction.channel,
      currency: transaction.currency,
      amount: transaction.amountPesewas,
      paid_at: transaction.paidAt,
      reference: transaction.reference,
      transaction_id: transaction.transactionId,
    };
  }
}
