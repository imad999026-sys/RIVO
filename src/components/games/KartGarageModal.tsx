import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Car,
  Check,
  Lock,
  Palette,
  RotateCw,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  KART_CAR_CATALOG,
  KART_PAINT_CATALOG,
  KART_PAINT_PRICE_COINS,
  getKartCarSpec,
  type KartCarId,
  type KartPaintId,
  type UserKartGarageView,
} from '../../config/kartGarageConfig';
import { apiRequest } from '../../lib/api';
import { useGraphicsQuality } from '../../lib/graphicsSettings';
import { setCarGlbManifest } from '../../game3d/racing/carModels';
import {
  mountCarTurntablePreview,
  type CarCameraPreset,
  type CarTurntableController,
} from '../../game3d/racing/carTurntableScene';
import { CoinIcon } from '../CoinIcon';

interface KartGarageModalProps {
  walletBalance: number;
  onClose: () => void;
  onGarageUpdated?: (garage: UserKartGarageView, walletBalance: number) => void;
}

interface GarageApiResponse {
  garage: UserKartGarageView;
  glbManifest?: Partial<Record<KartCarId, boolean>>;
  walletBalance: number;
}

export default function KartGarageModal({
  walletBalance: initialBalance,
  onClose,
  onGarageUpdated,
}: KartGarageModalProps) {
  const [garage, setGarage] = useState<UserKartGarageView>({
    ownedCarIds: ['starter_hatch'],
    ownedPaintIds: ['crimson_velocity'],
    selectedCarId: 'starter_hatch',
    selectedPaintId: 'crimson_velocity',
    selectedPaintByCar: { starter_hatch: 'crimson_velocity' },
    updatedAt: '',
  });
  const [balance, setBalance] = useState<number>(initialBalance);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'MY_CARS' | 'SHOP' | 'PAINT'>('SHOP');
  const [previewCarId, setPreviewCarId] = useState<KartCarId>('starter_hatch');
  const [previewPaintId, setPreviewPaintId] = useState<KartPaintId>('crimson_velocity');
  const [confirmBuy, setConfirmBuy] = useState<
    | { kind: 'CAR'; id: KartCarId; name: string; price: number }
    | { kind: 'PAINT'; id: KartPaintId; name: string; price: number }
    | null
  >(null);

  const { effectiveQuality } = useGraphicsQuality();
  const [cameraPreset, setCameraPreset] = useState<CarCameraPreset>('three_quarter');
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const turntableRef = useRef<CarTurntableController | null>(null);

  useEffect(() => {
    setBalance(initialBalance);
  }, [initialBalance]);

  const loadGarage = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<GarageApiResponse>('/api/kart-garage');
      if (res.glbManifest) {
        setCarGlbManifest(res.glbManifest);
      }
      setGarage(res.garage);
      setBalance(res.walletBalance);
      setPreviewCarId(res.garage.selectedCarId);
      setPreviewPaintId(res.garage.selectedPaintId);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not load Garage.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGarage();
  }, [loadGarage]);

  // Mount 3D Turntable Showroom once and dispose cleanly on close
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const ctrl = mountCarTurntablePreview({
      container: host,
      carId: previewCarId,
      paintId: previewPaintId,
      qualityTier: effectiveQuality,
    });
    turntableRef.current = ctrl;
    return () => {
      ctrl.dispose();
      turntableRef.current = null;
    };
  }, []);

  useEffect(() => {
    turntableRef.current?.setQualityTier(effectiveQuality);
  }, [effectiveQuality]);

  // Sync turntable preview when user clicks a car or paint swatch
  useEffect(() => {
    turntableRef.current?.setCar(previewCarId, previewPaintId);
  }, [previewCarId, previewPaintId]);

  const previewCar = useMemo(() => getKartCarSpec(previewCarId), [previewCarId]);
  const ownsPreviewCar = garage.ownedCarIds.includes(previewCar.id);
  const isEquippedCar = garage.selectedCarId === previewCar.id;

  const displayedCars = useMemo(() => {
    if (activeTab === 'MY_CARS') {
      return KART_CAR_CATALOG.filter((c) => garage.ownedCarIds.includes(c.id));
    }
    return KART_CAR_CATALOG;
  }, [activeTab, garage.ownedCarIds]);

  const handleSelectCar = async (carId: KartCarId) => {
    setPreviewCarId(carId);
    const carSpec = getKartCarSpec(carId);
    const savedPaint = garage.selectedPaintByCar[carId] || carSpec.defaultPaintId;
    setPreviewPaintId(savedPaint);

    if (!garage.ownedCarIds.includes(carId)) return;
    if (garage.selectedCarId === carId) return;

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ garage: UserKartGarageView; walletBalance: number }>(
        '/api/kart-garage/select',
        { method: 'POST', body: { carId } }
      );
      setGarage(res.garage);
      setBalance(res.walletBalance);
      setNoticeMsg(`${carSpec.name} selected for all races.`);
      onGarageUpdated?.(res.garage, res.walletBalance);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not select car.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPaint = async (paintId: KartPaintId) => {
    setPreviewPaintId(paintId);
    const isOwned =
      garage.ownedPaintIds.includes(paintId) || paintId === previewCar.defaultPaintId;
    if (!isOwned || !ownsPreviewCar) return;

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ garage: UserKartGarageView; walletBalance: number }>(
        '/api/kart-garage/select',
        { method: 'POST', body: { carId: previewCar.id, paintId } }
      );
      setGarage(res.garage);
      setBalance(res.walletBalance);
      setNoticeMsg('Metallic paint applied.');
      onGarageUpdated?.(res.garage, res.walletBalance);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not apply paint.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPurchase = async () => {
    if (!confirmBuy || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      if (confirmBuy.kind === 'CAR') {
        const res = await apiRequest<{ garage: UserKartGarageView; walletBalance: number }>(
          '/api/kart-garage/purchase-car',
          { method: 'POST', body: { carId: confirmBuy.id } }
        );
        setGarage(res.garage);
        setBalance(res.walletBalance);
        setPreviewCarId(res.garage.selectedCarId);
        setPreviewPaintId(res.garage.selectedPaintId);
        setNoticeMsg(`${confirmBuy.name} purchased and equipped! Official receipt sent to your inbox.`);
        onGarageUpdated?.(res.garage, res.walletBalance);
      } else {
        const res = await apiRequest<{ garage: UserKartGarageView; walletBalance: number }>(
          '/api/kart-garage/purchase-paint',
          { method: 'POST', body: { paintId: confirmBuy.id } }
        );
        setGarage(res.garage);
        setBalance(res.walletBalance);
        setPreviewPaintId(res.garage.selectedPaintId);
        setNoticeMsg(`${confirmBuy.name} unlocked and applied! Official receipt sent to your inbox.`);
        onGarageUpdated?.(res.garage, res.walletBalance);
      }
      setConfirmBuy(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Purchase failed.');
      setConfirmBuy(null);
    } finally {
      setBusy(false);
    }
  };

  // Balanced stat bar calculation (cheapest -> dearest: +8% top speed, +10% accel, +10% handling)
  const topSpeedPct = Math.round(((previewCar.topSpeedMul - 1) / 0.08) * 100);
  const accelPct = Math.round(((previewCar.accelMul - 1) / 0.1) * 100);
  const handlingPct = Math.round(((previewCar.handlingMul - 1) / 0.1) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050811]/92 flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[94dvh] flex flex-col rounded-2xl bg-[#0B1220] border border-[#24364A] shadow-2xl overflow-hidden"
      >
        {/* Top Bar */}
        <header className="shrink-0 h-14 px-4 border-b border-[#1D2D44] flex items-center justify-between gap-3 bg-[#090F1B]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Car className="w-5 h-5 text-[#F5C542] shrink-0" />
            <h2 className="text-sm sm:text-base font-display font-black text-white whitespace-nowrap truncate">
              Kart Smash Garage &amp; Car Shop
            </h2>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-mono-num tabular-nums font-black text-[#F5C542]">
              <CoinIcon size="xs" />
              <span>{balance.toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close garage"
              className="w-10 h-10 rounded-xl bg-[#111A28] hover:bg-[#1B293F] border border-[#24364A] text-[#CBD5E1] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Main 2-Column Showroom Split */}
        <div className="flex-1 min-h-0 grid lg:grid-cols-[1.15fr_1fr] overflow-y-auto lg:overflow-hidden">
          {/* Left: 3D Turntable Preview + Car Specs */}
          <section className="flex flex-col border-b lg:border-b-0 lg:border-r border-[#1D2D44] bg-[#080D17]">
            <div className="relative w-full h-[230px] sm:h-[290px] lg:flex-1 lg:min-h-[280px] overflow-hidden">
              <div ref={canvasHostRef} className="absolute inset-0 w-full h-full touch-none" />

              {/* Subtle Top-Left Model Title */}
              <div className="pointer-events-none absolute top-3 left-3 z-10">
                <p className="text-[11px] font-semibold text-[#9BB0C9]">
                  {previewCar.tierLabel} · {previewCar.displayTopSpeedKmh} km/h
                </p>
                <h3 className="text-lg sm:text-xl font-display font-black text-white leading-tight">
                  {previewCar.name}
                </h3>
              </div>

              <div className="absolute bottom-2.5 left-3 z-10 flex items-center gap-1">
                {(
                  [
                    { id: 'three_quarter', label: '3/4' },
                    { id: 'side', label: 'Side' },
                    { id: 'rear', label: 'Rear' },
                    { id: 'cockpit', label: 'Cabin' },
                  ] as { id: CarCameraPreset; label: string }[]
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setCameraPreset(v.id);
                      turntableRef.current?.setCameraPreset(v.id);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                      cameraPreset === v.id
                        ? 'bg-[#087FFF] border-[#38B6FF] text-white'
                        : 'bg-[#080D17]/85 border-white/15 text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              <div className="pointer-events-none absolute bottom-2.5 right-3 z-10 inline-flex items-center gap-1 text-[11px] text-[#9BB0C9]">
                <RotateCw className="w-3.5 h-3.5" />
                <span>Drag to inspect 360°</span>
              </div>
            </div>

            {/* Balanced Performance Spec Strip */}
            <div className="p-4 border-t border-[#1D2D44] bg-[#0B1220] space-y-3">
              <p className="text-xs text-[#A5B4C7] leading-snug">{previewCar.tagline}</p>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#9BB0C9]">
                    <span>Top Speed</span>
                    <span className="font-mono-num tabular-nums font-bold text-white">
                      +{Math.round((previewCar.topSpeedMul - 1) * 1000) / 10}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#162236] overflow-hidden">
                    <div
                      className="h-full bg-[#F5C542] transition-all"
                      style={{ width: `${Math.max(18, 20 + topSpeedPct * 0.8)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#9BB0C9]">
                    <span>Accel</span>
                    <span className="font-mono-num tabular-nums font-bold text-white">
                      +{Math.round((previewCar.accelMul - 1) * 1000) / 10}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#162236] overflow-hidden">
                    <div
                      className="h-full bg-[#38B6FF] transition-all"
                      style={{ width: `${Math.max(18, 20 + accelPct * 0.8)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#9BB0C9]">
                    <span>Handling</span>
                    <span className="font-mono-num tabular-nums font-bold text-white">
                      +{Math.round((previewCar.handlingMul - 1) * 1000) / 10}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#162236] overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{ width: `${Math.max(18, 20 + handlingPct * 0.8)}%` }}
                    />
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[#7E92AA]">
                Fair-play cap: max +8% speed and +10% accel/handling across all cars so racing skill decides every finish.
              </p>

              {/* Primary CTA for Previewed Car */}
              <div className="pt-1 flex items-center gap-2">
                {ownsPreviewCar ? (
                  <button
                    type="button"
                    disabled={busy || isEquippedCar}
                    onClick={() => void handleSelectCar(previewCar.id)}
                    className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                      isEquippedCar
                        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 cursor-default'
                        : 'bg-[#087FFF] hover:bg-[#38B6FF] text-white'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>{isEquippedCar ? 'Equipped for Every Race' : `Equip ${previewCar.name}`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || balance < previewCar.priceCoins}
                    onClick={() =>
                      setConfirmBuy({
                        kind: 'CAR',
                        id: previewCar.id,
                        name: previewCar.name,
                        price: previewCar.priceCoins,
                      })
                    }
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#F5C542] to-[#F59E0B] hover:brightness-105 disabled:opacity-45 text-[#080C14] text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CoinIcon size="xs" />
                    <span>
                      {balance < previewCar.priceCoins
                        ? `Need ${previewCar.priceCoins.toLocaleString()} Coins`
                        : `Buy ${previewCar.name} · ${previewCar.priceCoins.toLocaleString()} Coins`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Right: Tabs (Car Shop / My Cars / Paint Colors) */}
          <section className="flex flex-col min-h-0 bg-[#0B1220]">
            {/* Segmented Tab Switcher */}
            <div className="shrink-0 p-3 border-b border-[#1D2D44] grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'SHOP', label: 'Car Shop', icon: ShoppingBag },
                  { id: 'MY_CARS', label: `My Cars (${garage.ownedCarIds.length})`, icon: Car },
                  { id: 'PAINT', label: 'Paint (500)', icon: Palette },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`min-h-[40px] px-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                      active
                        ? 'bg-[#17263D] text-white border border-[#38B6FF]/60'
                        : 'bg-[#080E1A] text-[#8EA0B8] border border-[#1B2A40] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {errorMsg && (
              <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}
            {noticeMsg && (
              <div className="mx-3 mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200">
                {noticeMsg}
              </div>
            )}

            {/* Scrollable Catalog List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
              {loading ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-16 rounded-xl bg-[#111C2E] animate-pulse" />
                  ))}
                </div>
              ) : activeTab === 'PAINT' ? (
                <div className="space-y-3">
                  <p className="text-xs text-[#9BB0C9] px-1">
                    Metallic clear-coat finishes for {previewCar.name}. Unlock any paint once for{' '}
                    <span className="text-[#F5C542] font-bold">
                      {KART_PAINT_PRICE_COINS.toLocaleString()} RIVO Coins
                    </span>
                    .
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {KART_PAINT_CATALOG.map((paint) => {
                      const owned =
                        garage.ownedPaintIds.includes(paint.id) ||
                        paint.id === previewCar.defaultPaintId;
                      const active = previewPaintId === paint.id;
                      return (
                        <button
                          key={paint.id}
                          type="button"
                          onClick={() => {
                            if (owned) {
                              void handleSelectPaint(paint.id);
                            } else {
                              setPreviewPaintId(paint.id);
                            }
                          }}
                          className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-[#15243A] border-[#38B6FF]'
                              : 'bg-[#080E1A] border-[#1D2D44] hover:border-[#334E73]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-7 h-7 rounded-lg border border-white/25 shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${paint.hex} 0%, ${paint.accentHex} 100%)`,
                              }}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{paint.name}</p>
                              <p className="text-[11px] font-mono-num tabular-nums text-[#9BB0C9]">
                                {owned ? 'Owned' : `${paint.priceCoins} Coins`}
                              </p>
                            </div>
                          </div>

                          {!owned && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewPaintId(paint.id);
                                setConfirmBuy({
                                  kind: 'PAINT',
                                  id: paint.id,
                                  name: paint.name,
                                  price: paint.priceCoins,
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-[#F5C542] text-[#070A12] text-[11px] font-black shrink-0"
                            >
                              Buy
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                displayedCars.map((car) => {
                  const owned = garage.ownedCarIds.includes(car.id);
                  const equipped = garage.selectedCarId === car.id;
                  const inspecting = previewCarId === car.id;
                  return (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => void handleSelectCar(car.id)}
                      className={`w-full p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                        inspecting
                          ? 'bg-[#142339] border-[#38B6FF]'
                          : 'bg-[#080E1A] border-[#1D2D44] hover:border-[#314A6C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-white truncate">
                            {car.name}
                          </span>
                          <span className="text-[11px] text-[#8EA0B8]">{car.tierLabel}</span>
                        </div>
                        <p className="text-[11px] font-mono-num tabular-nums text-[#9BB0C9] mt-0.5">
                          {car.displayTopSpeedKmh} km/h · +{Math.round((car.topSpeedMul - 1) * 1000) / 10}% Spd · +{Math.round((car.handlingMul - 1) * 1000) / 10}% Hdl
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        {equipped ? (
                          <span className="text-xs font-extrabold text-emerald-300">Equipped</span>
                        ) : owned ? (
                          <span className="text-xs font-bold text-[#38B6FF]">Owned</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-mono-num tabular-nums font-black text-[#F5C542]">
                            <Lock className="w-3 h-3 text-[#8EA0B8]" />
                            <CoinIcon size="xs" />
                            <span>{car.priceCoins.toLocaleString()}</span>
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Non-Refundable Purchase Confirmation Dialog */}
        {confirmBuy && (
          <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#10192B] border border-[#F5C542]/50 p-5 space-y-4 shadow-2xl">
              <div className="space-y-1">
                <h3 className="text-base font-display font-black text-white">
                  Confirm Garage Purchase
                </h3>
                <p className="text-xs text-[#CBD5E1] leading-relaxed">
                  Buy <strong className="text-white">{confirmBuy.name}</strong> for{' '}
                  <strong className="text-[#F5C542] font-mono-num tabular-nums">
                    {confirmBuy.price.toLocaleString()} RIVO Coins
                  </strong>
                  ? All Car Shop &amp; Paint purchases are final (no refunds). An official receipt will be sent to your inbox.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmBuy(null)}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#1B293F] text-[#CBD5E1] text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || balance < confirmBuy.price}
                  onClick={() => void handleConfirmPurchase()}
                  className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-[#F5C542] to-[#F59E0B] text-[#080C14] text-xs font-black cursor-pointer disabled:opacity-45"
                >
                  {busy ? 'Processing...' : `Pay ${confirmBuy.price.toLocaleString()}`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
