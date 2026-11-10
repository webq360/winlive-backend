import mongoose from 'mongoose';
import { User } from '../models/User';
import { Agency } from '../models/Agency';
import BD from '../models/BD';
import { BDM } from '../models/BDM';
import { WalletTransaction } from '../models/WalletTransaction';

export interface CommissionDistributionResult {
  giftCoins: number;
  host: {
    userId: string;
    name: string;
    earnedBeans: number;
    rate: number;
  };
  agency?: {
    agencyId: string;
    agencyCode: string;
    agencyName: string;
    ownerUserId: string;
    commissionBeans: number;
    rate: number;
  };
  bd?: {
    bdId: string;
    bdName: string;
    userId: string;
    commissionBeans: number;
    rate: number;
  };
  bdm?: {
    bdmId: string;
    bdmName: string;
    userId: string;
    commissionBeans: number;
    rate: number;
  };
}

export class CommissionService {
  /**
   * Distributes beans and commissions across the entire hierarchy:
   * Host (Receiving %) -> Agency (Agency %) -> BD (BD %) -> BDM (BDM %)
   */
  public static async distributeGiftCommission(
    hostUserId: string | mongoose.Types.ObjectId,
    giftCoins: number,
    description: string = 'Live Room Gift Commission'
  ): Promise<CommissionDistributionResult | null> {
    try {
      if (giftCoins <= 0) return null;

      // 1. Fetch Host User
      const host = await User.findById(hostUserId);
      if (!host) {
        console.warn(`[CommissionService] Host not found with ID: ${hostUserId}`);
        return null;
      }

      // Default Host commission rate (e.g., 70% of gift value converted to Beans)
      const hostRate = 70;
      const hostEarnedBeans = Math.floor(giftCoins * (hostRate / 100));

      // Credit Host Beans
      host.beans = (host.beans || 0) + hostEarnedBeans;
      await host.save();

      // Log Host Transaction
      await WalletTransaction.create({
        userId: host._id,
        userNumericId: String(host.userId || host._id),
        userName: host.fullName || host.username || 'Host',
        walletType: 'bean',
        transactionType: 'gift_income',
        amount: hostEarnedBeans,
        isCredit: true,
        balanceBefore: host.beans - hostEarnedBeans,
        balanceAfter: host.beans,
        status: 'completed',
        description: `Host gift receiving (${hostRate}%): ${description}`,
        referenceModel: 'User',
        referenceId: host._id,
      });

      const result: CommissionDistributionResult = {
        giftCoins,
        host: {
          userId: String(host._id),
          name: host.fullName || host.username || 'Host',
          earnedBeans: hostEarnedBeans,
          rate: hostRate,
        },
      };

      // 2. Check if Host belongs to an approved Agency
      if (host.agencyCode && host.agencyJoinStatus === 'approved') {
        const agency = await Agency.findOne({
          agencyCode: host.agencyCode,
          status: { $in: ['approved', 'active'] },
        });

        if (agency && agency.ownerId) {
          const agencyRate = agency.commissionRate || 20; // Default 20%
          const agencyCommissionBeans = Math.floor(giftCoins * (agencyRate / 100));

          if (agencyCommissionBeans > 0) {
            const agencyOwner = await User.findById(agency.ownerId);
            if (agencyOwner) {
              agencyOwner.beans = (agencyOwner.beans || 0) + agencyCommissionBeans;
              await agencyOwner.save();

              // Update Agency total earnings in DB
              agency.totalEarnings = (agency.totalEarnings || 0) + agencyCommissionBeans;
              await agency.save();

              await WalletTransaction.create({
                userId: agencyOwner._id,
                userNumericId: String(agencyOwner.userId || agencyOwner._id),
                userName: agencyOwner.fullName || agencyOwner.username || 'Agency Owner',
                walletType: 'bean',
                transactionType: 'commission',
                amount: agencyCommissionBeans,
                isCredit: true,
                balanceBefore: agencyOwner.beans - agencyCommissionBeans,
                balanceAfter: agencyOwner.beans,
                status: 'completed',
                description: `Agency Commission (${agencyRate}%) from host @${host.username} (${agency.agencyName})`,
                referenceModel: 'Agency',
                referenceId: agency._id,
              });

              result.agency = {
                agencyId: String(agency._id),
                agencyCode: agency.agencyCode,
                agencyName: agency.agencyName,
                ownerUserId: String(agencyOwner._id),
                commissionBeans: agencyCommissionBeans,
                rate: agencyRate,
              };

              // 3. Check if Agency belongs to an approved BD
              const bdQuery: any[] = [];
              if (agency.bdId) bdQuery.push({ _id: agency.bdId });
              if (agency.bdCode) bdQuery.push({ bdId: agency.bdCode });

              if (bdQuery.length > 0 && agency.bdJoinStatus !== 'rejected') {
                const bd = await BD.findOne({
                  $or: bdQuery,
                  status: { $in: ['active', 'approved'] },
                });

                if (bd && bd.userId) {
                  const bdRate = bd.commissionRate || 5; // Default 5%
                  const bdCommissionBeans = Math.floor(giftCoins * (bdRate / 100));

                  if (bdCommissionBeans > 0) {
                    const bdUser = await User.findById(bd.userId);
                    if (bdUser) {
                      bdUser.beans = (bdUser.beans || 0) + bdCommissionBeans;
                      await bdUser.save();

                      bd.monthlyRevenue = (bd.monthlyRevenue || 0) + bdCommissionBeans;
                      await bd.save();

                      await WalletTransaction.create({
                        userId: bdUser._id,
                        userNumericId: String(bdUser.userId || bdUser._id),
                        userName: bdUser.fullName || bdUser.username || bd.name,
                        walletType: 'bean',
                        transactionType: 'commission',
                        amount: bdCommissionBeans,
                        isCredit: true,
                        balanceBefore: bdUser.beans - bdCommissionBeans,
                        balanceAfter: bdUser.beans,
                        status: 'completed',
                        description: `BD Commission (${bdRate}%) from Agency: ${agency.agencyName}`,
                        referenceModel: 'BD',
                        referenceId: bd._id,
                      });

                      result.bd = {
                        bdId: bd.bdId,
                        bdName: bd.name,
                        userId: String(bdUser._id),
                        commissionBeans: bdCommissionBeans,
                        rate: bdRate,
                      };

                      // 4. Check if BD belongs to an approved BDM
                      const bdmQuery: any[] = [];
                      if (bd.bdmId) bdmQuery.push({ _id: bd.bdmId });
                      if (bd.bdmCode) bdmQuery.push({ bdmId: bd.bdmCode });

                      if (bdmQuery.length > 0 && bd.bdmJoinStatus === 'approved') {
                        const bdm = await BDM.findOne({
                          $or: bdmQuery,
                          status: { $in: ['active', 'approved'] },
                        });

                        if (bdm && bdm.userId) {
                          const bdmRate = bdm.commissionRate || 2; // Default 2%
                          const bdmCommissionBeans = Math.floor(giftCoins * (bdmRate / 100));

                          if (bdmCommissionBeans > 0) {
                            const bdmUser = await User.findById(bdm.userId);
                            if (bdmUser) {
                              bdmUser.beans = (bdmUser.beans || 0) + bdmCommissionBeans;
                              await bdmUser.save();

                              bdm.totalRevenue = (bdm.totalRevenue || 0) + bdmCommissionBeans;
                              await bdm.save();

                              await WalletTransaction.create({
                                userId: bdmUser._id,
                                userNumericId: String(bdmUser.userId || bdmUser._id),
                                userName: bdmUser.fullName || bdmUser.username || bdm.name,
                                walletType: 'bean',
                                transactionType: 'commission',
                                amount: bdmCommissionBeans,
                                isCredit: true,
                                balanceBefore: bdmUser.beans - bdmCommissionBeans,
                                balanceAfter: bdmUser.beans,
                                status: 'completed',
                                description: `BDM Override Commission (${bdmRate}%) from BD: ${bd.name}`,
                                referenceModel: 'BDM',
                                referenceId: bdm._id,
                              });

                              result.bdm = {
                                bdmId: bdm.bdmId,
                                bdmName: bdm.name,
                                userId: String(bdmUser._id),
                                commissionBeans: bdmCommissionBeans,
                                rate: bdmRate,
                              };
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      return result;
    } catch (error) {
      console.error('[CommissionService] Error distributing commission:', error);
      return null;
    }
  }
}
