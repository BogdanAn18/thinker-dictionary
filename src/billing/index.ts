import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type BillingMode = 'production' | 'sandbox' | 'unconfigured';

export type BillingAvailability = {
  status: 'available' | 'unavailable' | 'unconfigured';
  mode: BillingMode;
  formattedPrice?: string;
  message?: string;
};

export type ProEntitlement = {
  isPro: boolean;
  status: 'verified' | 'cached' | 'none' | 'unavailable';
  mode: BillingMode;
  verifiedAt?: number;
  message?: string;
};

export type ProPurchaseResult = {
  status: 'purchased' | 'cancelled' | 'pending' | 'unavailable' | 'failed';
  entitlement: ProEntitlement;
  message?: string;
};

type NativeBilling = {
  getBillingAvailability(): Promise<BillingAvailability>;
  getProEntitlement(): Promise<ProEntitlement>;
  restorePro(): Promise<ProEntitlement>;
  purchasePro(): Promise<ProPurchaseResult>;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeBilling>('LexiconRuStorePro') : null;
const message = 'Покупки Pro доступны в Android-сборке с настроенным RuStore.';
const unavailableEntitlement: ProEntitlement = { isPro: false, status: 'unavailable', mode: 'unconfigured', message };

export async function getBillingAvailability(): Promise<BillingAvailability> {
  return native ? native.getBillingAvailability() : { status: 'unconfigured', mode: 'unconfigured', message };
}

export async function getProEntitlement(): Promise<ProEntitlement> {
  return native ? native.getProEntitlement() : unavailableEntitlement;
}

export async function restorePro(): Promise<ProEntitlement> {
  return native ? native.restorePro() : unavailableEntitlement;
}

export async function purchasePro(): Promise<ProPurchaseResult> {
  return native ? native.purchasePro() : { status: 'unavailable', entitlement: unavailableEntitlement, message };
}
