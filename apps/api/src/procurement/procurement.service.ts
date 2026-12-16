import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PurchaseRequestStatus, PurchaseOrderStatus } from '@prisma/client';

@Injectable()
export class ProcurementService {
  constructor(private prisma: PrismaService) {}

  async getDashboard(schoolId: string) {
    const [pendingRequests, pendingOrders, suppliersCount, recentOrders] = await Promise.all([
      this.prisma.purchaseRequest.count({ where: { schoolId, status: PurchaseRequestStatus.UNDER_REVIEW } }),
      this.prisma.purchaseOrder.count({ where: { schoolId, status: PurchaseOrderStatus.APPROVED } }),
      this.prisma.supplier.count({ where: { schoolId } }),
      this.prisma.purchaseOrder.findMany({
        where: { schoolId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { supplier: true },
      }),
    ]);

    return {
      pendingRequests,
      pendingOrders,
      suppliersCount,
      recentOrders,
    };
  }

  // --- SUPPLIERS ---
  async getSuppliers(schoolId: string) {
    return this.prisma.supplier.findMany({ where: { schoolId }, orderBy: { name: 'asc' } });
  }

  async createSupplier(schoolId: string, data: any) {
    const name = String(data?.name ?? '').trim();
    const code = String(data?.code ?? '').trim().toUpperCase();
    if (!name || !code) {
      throw new BadRequestException('Supplier name and code are required.');
    }

    const duplicate = await this.prisma.supplier.findFirst({
      where: { schoolId, code },
      select: { id: true },
    });
    if (duplicate) throw new BadRequestException('A supplier with this code already exists.');

    return this.prisma.supplier.create({
      data: {
        schoolId,
        name,
        code,
        contactName: data?.contactName?.trim() || null,
        email: data?.email?.trim() || null,
        phone: data?.phone?.trim() || null,
        address: data?.address?.trim() || null,
        taxId: data?.taxId?.trim() || null,
        notes: data?.notes?.trim() || null,
        categories: Array.isArray(data?.categories)
          ? data.categories.map((entry: unknown) => String(entry).trim()).filter(Boolean)
          : [],
        status: data?.status || 'ACTIVE',
      },
    });
  }

  // --- PURCHASE REQUESTS ---
  async getPurchaseRequests(schoolId: string) {
    return this.prisma.purchaseRequest.findMany({
      where: { schoolId },
      include: { requester: { select: { firstName: true, lastName: true } }, items: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPurchaseRequest(schoolId: string, userId: string, data: any) {
    const reason = String(data?.reason ?? '').trim();
    if (!reason) {
      throw new BadRequestException('Provide a reason for this purchase request.');
    }

    const rawItems = Array.isArray(data?.items) ? data.items : [];
    if (rawItems.length === 0) {
      throw new BadRequestException('Add at least one item to the request.');
    }

    const items: {
      itemId: string | null;
      description: string;
      quantity: number;
      estimatedUnitPrice: number | null;
    }[] = [];

    for (const [index, raw] of rawItems.entries()) {
      const description = String(raw?.description ?? '').trim();
      const quantity = Number(raw?.quantity);
      if (!description) {
        throw new BadRequestException(`Item ${index + 1} needs a description.`);
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new BadRequestException(`Item ${index + 1} needs a whole quantity greater than zero.`);
      }

      // An empty string used to reach Prisma as a foreign key and fail with a
      // 500, so an unselected catalogue item is normalised to null here.
      const itemId = raw?.itemId ? String(raw.itemId) : null;
      if (itemId) {
        const item = await this.prisma.inventoryItem.findFirst({
          where: { id: itemId, schoolId },
          select: { id: true },
        });
        if (!item) {
          throw new NotFoundException('One of the selected catalogue items does not belong to this school.');
        }
      }

      const rawPrice = raw?.estimatedUnitPrice;
      const estimatedUnitPrice =
        rawPrice === undefined || rawPrice === null || rawPrice === '' ? null : Number(rawPrice);
      if (estimatedUnitPrice !== null && (!Number.isFinite(estimatedUnitPrice) || estimatedUnitPrice < 0)) {
        throw new BadRequestException(`Item ${index + 1} has an invalid estimated unit price.`);
      }

      items.push({ itemId, description, quantity, estimatedUnitPrice });
    }

    return this.prisma.purchaseRequest.create({
      data: {
        schoolId,
        requesterId: userId,
        requestNumber: `PR-${Date.now()}`,
        reason,
        priority: data?.priority || 'NORMAL',
        items: { create: items },
      },
      include: { requester: { select: { firstName: true, lastName: true } }, items: true },
    });
  }

  private static readonly REQUEST_TRANSITIONS: Record<string, PurchaseRequestStatus[]> = {
    DRAFT: [PurchaseRequestStatus.SUBMITTED, PurchaseRequestStatus.CANCELLED],
    SUBMITTED: [
      PurchaseRequestStatus.UNDER_REVIEW,
      PurchaseRequestStatus.APPROVED,
      PurchaseRequestStatus.REJECTED,
      PurchaseRequestStatus.CANCELLED,
    ],
    UNDER_REVIEW: [
      PurchaseRequestStatus.APPROVED,
      PurchaseRequestStatus.REJECTED,
      PurchaseRequestStatus.CANCELLED,
    ],
    APPROVED: [PurchaseRequestStatus.ORDERED, PurchaseRequestStatus.CANCELLED],
    REJECTED: [PurchaseRequestStatus.UNDER_REVIEW],
    ORDERED: [
      PurchaseRequestStatus.PARTIALLY_FULFILLED,
      PurchaseRequestStatus.FULFILLED,
      PurchaseRequestStatus.CANCELLED,
    ],
    PARTIALLY_FULFILLED: [PurchaseRequestStatus.FULFILLED],
    FULFILLED: [],
    CANCELLED: [],
  };

  async updatePurchaseRequestStatus(schoolId: string, id: string, data: any) {
    const status = String(data?.status ?? '').trim().toUpperCase() as PurchaseRequestStatus;
    if (!Object.values(PurchaseRequestStatus).includes(status)) {
      throw new BadRequestException('Unknown purchase request status.');
    }

    const existing = await this.prisma.purchaseRequest.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Purchase request not found');
    if (existing.status === status) return existing;

    const allowed = ProcurementService.REQUEST_TRANSITIONS[String(existing.status)] ?? [];
    if (!allowed.includes(status)) {
      throw new BadRequestException(
        `A purchase request cannot move from ${existing.status} to ${status}.`,
      );
    }

    return this.prisma.purchaseRequest.update({
      where: { id },
      data: { status },
      include: { requester: { select: { firstName: true, lastName: true } }, items: true },
    });
  }

  // --- PURCHASE ORDERS ---
  async getPurchaseOrders(schoolId: string) {
    return this.prisma.purchaseOrder.findMany({
      where: { schoolId },
      include: { supplier: true, items: true },
    });
  }

  async createPurchaseOrder(schoolId: string, data: any) {
    return this.prisma.purchaseOrder.create({
      data: {
        schoolId,
        poNumber: `PO-${Date.now()}`,
        supplierId: data.supplierId,
        requestId: data.requestId,
        subtotal: data.subtotal,
        totalAmount: data.totalAmount,
        items: {
          create: data.items,
        },
      },
    });
  }

  async receiveGoods(schoolId: string, userId: string, data: any) {
    const rawItems = Array.isArray(data?.items) ? data.items : [];
    if (rawItems.length === 0) {
      throw new BadRequestException('Add at least one received item.');
    }

    const poId = data?.poId ? String(data.poId) : null;
    if (poId) {
      const order = await this.prisma.purchaseOrder.findFirst({
        where: { id: poId, schoolId },
        select: { id: true },
      });
      if (!order) throw new NotFoundException('Purchase order not found in this school.');
    }

    type ReceivedItem = {
      poItemId: string | null;
      quantityReceived: number;
      quantityRejected: number;
      condition: string | null;
      itemId: string | null;
      locationId: string | null;
    };

    const items: ReceivedItem[] = [];

    for (const [index, raw] of rawItems.entries()) {
      const quantityReceived = Number(raw?.quantityReceived);
      if (!Number.isInteger(quantityReceived) || quantityReceived <= 0) {
        throw new BadRequestException(`Item ${index + 1} needs a whole received quantity greater than zero.`);
      }

      const rejectedRaw = Number(raw?.quantityRejected ?? 0);
      const quantityRejected = Number.isInteger(rejectedRaw) && rejectedRaw >= 0 ? rejectedRaw : 0;
      if (quantityRejected > quantityReceived) {
        throw new BadRequestException(`Item ${index + 1} rejects more units than were received.`);
      }

      const itemId = raw?.itemId ? String(raw.itemId) : null;
      const locationId = raw?.locationId ? String(raw.locationId) : null;

      if (itemId) {
        const item = await this.prisma.inventoryItem.findFirst({
          where: { id: itemId, schoolId },
          select: { id: true },
        });
        if (!item) throw new NotFoundException('One of the received items does not belong to this school.');
      }
      if (locationId) {
        const location = await this.prisma.inventoryLocation.findFirst({
          where: { id: locationId, schoolId },
          select: { id: true },
        });
        if (!location) throw new NotFoundException('One of the storage locations does not belong to this school.');
      }

      items.push({
        poItemId: raw?.poItemId ? String(raw.poItemId) : null,
        quantityReceived,
        quantityRejected,
        condition: raw?.condition ? String(raw.condition).trim() : null,
        itemId,
        locationId,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const receipt = await tx.goodsReceipt.create({
        data: {
          schoolId,
          receiptNumber: `GR-${Date.now()}`,
          poId,
          receivedById: userId,
          deliveryNoteNumber: data?.deliveryNoteNumber?.trim() || null,
          notes: data?.notes?.trim() || null,
          // `itemId` / `locationId` are stock targets, not receipt-line columns;
          // passing them through made Prisma reject every goods receipt.
          items: {
            create: items.map((item) => ({
              poItemId: item.poItemId,
              quantityReceived: item.quantityReceived,
              quantityRejected: item.quantityRejected,
              condition: item.condition,
            })),
          },
        },
        include: { items: true },
      });

      // Update stock for each item that names an inventory item and a location.
      for (const item of items) {
        if (item.itemId && item.locationId) {
          const balance = await tx.inventoryBalance.findUnique({
            where: { itemId_locationId: { itemId: item.itemId, locationId: item.locationId } },
          });

          if (balance) {
            await tx.inventoryBalance.update({
              where: { id: balance.id },
              data: {
                onHand: { increment: item.quantityReceived },
                available: { increment: item.quantityReceived },
                lastMovementAt: new Date(),
              },
            });
          } else {
            await tx.inventoryBalance.create({
              data: {
                schoolId,
                itemId: item.itemId,
                locationId: item.locationId,
                onHand: item.quantityReceived,
                available: item.quantityReceived,
              },
            });
          }

          await tx.stockMovement.create({
            data: {
              schoolId,
              itemId: item.itemId,
              locationId: item.locationId,
              quantity: item.quantityReceived,
              type: 'RECEIPT',
              reference: receipt.id,
              reason: `Goods receipt ${receipt.receiptNumber}`,
              userId,
            },
          });
        }
      }

      return receipt;
    });
  }
}
