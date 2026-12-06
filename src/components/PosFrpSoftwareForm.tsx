import React, { useState, useRef } from 'react';
import {
  FrpRecord,
  CustomerType,
  FrpWorkType,
  BillStatus,
  IdProofType,
  MOBILE_BRANDS
} from '../types';
import {
  ShieldCheck,
  ScanBarcode,
  Camera,
  Upload,
  Trash2,
  PlusCircle,
  AlertCircle,
  UserCheck,
  Building2
} from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface PosFrpSoftwareFormProps {
  activeUserName?: string;
  onSaveAndAddToCart: (record: Omit<FrpRecord, 'id' | 'tokenNo' | 'date'>) => void;
}

const WORK_TYPES: FrpWorkType[] = [
  'FRP Unlock',
  'Google Account Bypass',
  'Mi Account Unlock',
  'Pattern / PIN / Password Unlock',
  'Flashing / Bootloop Repair',
  'Apple ID / iCloud Bypass',
  'Network / Country Unlock',
  'Hardware ISP Pinout',
  'Other Software Work'
];

const ID_PROOF_TYPES: IdProofType[] = [
  'Aadhaar Card',
  'Driving License',
  'Voter ID',
  'PAN Card',
  'Passport'
];

const BILL_STATUS_OPTIONS: { value: BillStatus; label: string }[] = [
  { value: 'bill_available', label: 'Original Bill Available' },
  { value: 'original_box_available', label: 'Original Box Available' },
  { value: 'aadhar_card_proof', label: 'Aadhaar Card Proof Only' },
  { value: 'no_bill_forgot_pattern', label: 'No Bill (Forgot Pattern/PIN)' },
  { value: 'second_hand_purchase', label: 'Second-Hand Phone' },
  { value: 'voter_id_proof', label: 'Voter ID Proof' },
  { value: 'driving_license_proof', label: 'Driving License Proof' },
  { value: 'other', label: 'Other Proof' }
];

function compressImageToDataUrl(file: File, maxDim = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export const PosFrpSoftwareForm: React.FC<PosFrpSoftwareFormProps> = ({
  activeUserName,
  onSaveAndAddToCart
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [customerType, setCustomerType] = useState<CustomerType>('direct_customer');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [idProofType, setIdProofType] = useState<IdProofType>('Aadhaar Card');
  const [idProofNumber, setIdProofNumber] = useState('');
  const [customerPhotoUrl, setCustomerPhotoUrl] = useState('');

  // Dealer / Other Shop fields
  const [shopName, setShopName] = useState('');
  const [shopkeeperName, setShopkeeperName] = useState('');
  const [shopkeeperMobile, setShopkeeperMobile] = useState('');

  // Device details
  const [mobileBrand, setMobileBrand] = useState('Samsung');
  const [modelName, setModelName] = useState('');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [billStatus, setBillStatus] = useState<BillStatus>('aadhar_card_proof');

  // Software Work & Charge
  const [workType, setWorkType] = useState<FrpWorkType>('FRP Unlock');
  const [chargeInput, setChargeInput] = useState('');
  const [technicianNotes, setTechnicianNotes] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(true);

  const [errorMsg, setErrorMsg] = useState('');
  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [isImeiScannerOpen, setIsImeiScannerOpen] = useState(false);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid JPEG/PNG image file.');
      return;
    }
    try {
      setIsCompressingPhoto(true);
      setErrorMsg('');
      const compressed = await compressImageToDataUrl(file, 960, 0.72);
      setCustomerPhotoUrl(compressed);
    } catch {
      setErrorMsg('Failed to process document photo. Try another image.');
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const handleAddSoftwareWorkToBill = () => {
    setErrorMsg('');
    const cleanName = customerName.trim();
    const cleanPhone = customerMobile.replace(/\D/g, '').slice(0, 12);
    const cleanIdNum = idProofNumber.trim();
    const cleanModel = modelName.trim();
    const cleanImei = imei1.replace(/\D/g, '').slice(0, 16);
    const charge = Math.max(0, parseFloat(chargeInput) || 0);

    if (!cleanName) {
      setErrorMsg('Customer name is required for FRP / Software register.');
      return;
    }
    if (cleanPhone.length < 10) {
      setErrorMsg('Please enter a valid 10-digit customer mobile number.');
      return;
    }
    if (!cleanIdNum) {
      setErrorMsg(`Please enter ${idProofType} number for KYC compliance.`);
      return;
    }
    if (!cleanModel) {
      setErrorMsg('Please enter mobile model name (e.g. A15 5G, Note 12).');
      return;
    }
    if (cleanImei.length < 10) {
      setErrorMsg('Please enter or scan valid IMEI 1 (15 digits recommended).');
      return;
    }
    if (charge <= 0) {
      setErrorMsg('Please enter software / FRP charge amount (₹).');
      return;
    }
    if (!declarationAccepted) {
      setErrorMsg('Please confirm the customer KYC / Police verification checkbox.');
      return;
    }

    onSaveAndAddToCart({
      customerType,
      customerName: cleanName,
      customerMobile: cleanPhone,
      customerAadhar: idProofType === 'Aadhaar Card' ? cleanIdNum.replace(/\D/g, '').slice(0, 12) : cleanIdNum,
      idProofType,
      idProofNumber: cleanIdNum,
      customerPhotoUrl: customerPhotoUrl || undefined,
      shopName: customerType === 'other_shop' ? shopName.trim() : undefined,
      shopkeeperName: customerType === 'other_shop' ? shopkeeperName.trim() : undefined,
      shopkeeperMobile: customerType === 'other_shop' ? shopkeeperMobile.trim() : undefined,
      mobileBrand,
      modelName: cleanModel,
      imei1: cleanImei,
      imei2: imei2.replace(/\D/g, '').slice(0, 16) || undefined,
      billStatus,
      workType,
      charge,
      paymentMode: 'Cash',
      status: 'Completed',
      technicianNotes: technicianNotes.trim() || undefined,
      declarationAccepted: true,
      verifiedBy: activeUserName || 'Counter'
    });

    // Reset form for next software entry
    setCustomerName('');
    setCustomerMobile('');
    setIdProofNumber('');
    setCustomerPhotoUrl('');
    setShopName('');
    setShopkeeperName('');
    setShopkeeperMobile('');
    setModelName('');
    setImei1('');
    setImei2('');
    setChargeInput('');
    setTechnicianNotes('');
    setErrorMsg('');
  };

  return (
    <div className="space-y-3 pt-1">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF] font-semibold">
          <ShieldCheck size={13} />
          <span>2. FRP / Software KYC &amp; Quick Bill</span>
        </label>
        <span className="text-[9px] text-[#8AB4FF] font-mono">Auto-saves to FRP Register</span>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-[11px]">
          <AlertCircle size={14} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-[#0F1117] border border-[#202533] rounded-xl p-3 space-y-3">
        {/* Customer Type Switch */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setCustomerType('direct_customer')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              customerType === 'direct_customer'
                ? 'bg-[#5B8DEF] border-[#5B8DEF] text-[#0F1117] font-bold'
                : 'bg-[#171A24] border-[#202533] text-gray-300 hover:text-white'
            }`}
          >
            <UserCheck size={13} />
            <span>Direct Customer</span>
          </button>
          <button
            type="button"
            onClick={() => setCustomerType('other_shop')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              customerType === 'other_shop'
                ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0F1117] font-bold'
                : 'bg-[#171A24] border-[#202533] text-gray-300 hover:text-white'
            }`}
          >
            <Building2 size={13} />
            <span>Other Shop / Dealer</span>
          </button>
        </div>

        {/* Dealer fields if Other Shop */}
        {customerType === 'other_shop' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-lg bg-[#171A24] border border-[#202533]">
            <input
              type="text"
              placeholder="Dealer Shop Name"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className="bg-[#0F1117] border border-[#202533] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 outline-none focus:border-[#5B8DEF]"
            />
            <input
              type="text"
              placeholder="Shopkeeper Name"
              value={shopkeeperName}
              onChange={(e) => setShopkeeperName(e.target.value)}
              className="bg-[#0F1117] border border-[#202533] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 outline-none focus:border-[#5B8DEF]"
            />
            <input
              type="tel"
              placeholder="Shopkeeper Mobile"
              value={shopkeeperMobile}
              onChange={(e) => setShopkeeperMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="bg-[#0F1117] border border-[#202533] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-gray-500 outline-none focus:border-[#5B8DEF]"
            />
          </div>
        )}

        {/* Customer Name & Mobile */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              Customer Name *
            </label>
            <input
              type="text"
              placeholder="Full name as per ID"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              Mobile Number *
            </label>
            <input
              type="tel"
              placeholder="10-digit mobile"
              value={customerMobile}
              onChange={(e) => setCustomerMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-gray-500 outline-none"
            />
          </div>
        </div>

        {/* ID Proof Type & Number */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              ID Proof Type
            </label>
            <select
              value={idProofType}
              onChange={(e) => setIdProofType(e.target.value as IdProofType)}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            >
              {ID_PROOF_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              {idProofType === 'Aadhaar Card' ? 'Aadhaar Number (12-digit) *' : `${idProofType} Number *`}
            </label>
            <input
              type="text"
              placeholder={idProofType === 'Aadhaar Card' ? '1234 5678 9012' : 'Enter ID number'}
              value={idProofNumber}
              onChange={(e) =>
                setIdProofNumber(
                  idProofType === 'Aadhaar Card'
                    ? e.target.value.replace(/\D/g, '').slice(0, 12)
                    : e.target.value.slice(0, 30)
                )
              }
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-gray-500 outline-none"
            />
          </div>
        </div>

        {/* Document / ID Photo Capture or Upload */}
        <div className="bg-[#171A24] border border-[#202533] rounded-lg p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono text-gray-300 uppercase">
              Document / Customer Photo (Optional)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isCompressingPhoto}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#5B8DEF]/15 hover:bg-[#5B8DEF]/25 border border-[#5B8DEF]/35 text-[#8AB4FF] text-[10px] font-semibold cursor-pointer"
              >
                <Camera size={12} />
                <span>Photo</span>
              </button>
              <button
                type="button"
                disabled={isCompressingPhoto}
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0F1117] hover:bg-white/5 border border-[#202533] text-gray-300 text-[10px] font-semibold cursor-pointer"
              >
                <Upload size={12} />
                <span>JPEG</span>
              </button>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoSelect}
                className="hidden"
              />
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoSelect}
                className="hidden"
              />
            </div>
          </div>

          {customerPhotoUrl && (
            <div className="flex items-center justify-between gap-2 bg-[#0F1117] border border-[#202533] rounded-lg p-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={customerPhotoUrl}
                  alt="KYC Proof"
                  className="w-10 h-10 rounded object-cover border border-[#202533] shrink-0"
                />
                <span className="text-[10px] text-emerald-400 font-medium truncate">
                  Document photo attached &amp; compressed
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCustomerPhotoUrl('')}
                className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                title="Remove photo"
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Device Brand, Model & IMEI */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">Brand *</label>
              <select
                value={mobileBrand}
                onChange={(e) => setMobileBrand(e.target.value)}
                className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2 py-1.5 text-xs text-white outline-none"
              >
                {MOBILE_BRANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="Redmi">Redmi</option>
                <option value="Poco">Poco</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">Model *</label>
              <input
                type="text"
                placeholder="e.g. A15 / Y20"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              IMEI 1 (15-digit) *
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Enter or scan IMEI 1"
                value={imei1}
                onChange={(e) => setImei1(e.target.value.replace(/\D/g, '').slice(0, 15))}
                className="flex-1 min-w-0 bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-gray-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setIsImeiScannerOpen(true)}
                title="Scan IMEI Barcode"
                className="p-1.5 rounded-lg bg-[#5B8DEF]/15 hover:bg-[#5B8DEF]/25 border border-[#5B8DEF]/35 text-[#8AB4FF] cursor-pointer shrink-0"
              >
                <ScanBarcode size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* IMEI 2 & Bill Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              IMEI 2 (Optional)
            </label>
            <input
              type="text"
              placeholder="Optional second IMEI"
              value={imei2}
              onChange={(e) => setImei2(e.target.value.replace(/\D/g, '').slice(0, 15))}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-gray-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              Bill / Ownership Proof
            </label>
            <select
              value={billStatus}
              onChange={(e) => setBillStatus(e.target.value as BillStatus)}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
            >
              {BILL_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Work Type 1-tap chips */}
        <div>
          <span className="block text-[10px] font-mono text-gray-400 uppercase mb-1.5">
            Software / Unlock Work Type *
          </span>
          <div className="flex flex-wrap gap-1.5">
            {WORK_TYPES.map((wt) => (
              <button
                key={wt}
                type="button"
                onClick={() => setWorkType(wt)}
                className={`px-2 py-1 text-[10px] rounded-lg border transition-colors cursor-pointer ${
                  workType === wt
                    ? 'bg-[#2DD4BF]/15 border-[#2DD4BF] text-[#2DD4BF] font-bold'
                    : 'bg-[#171A24] border-[#202533] text-gray-400 hover:text-white'
                }`}
              >
                {wt}
              </button>
            ))}
          </div>
        </div>

        {/* Charge & Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[#202533]">
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              Software / FRP Charge (₹) *
            </label>
            <input
              type="number"
              min="1"
              placeholder="e.g. 300"
              value={chargeInput}
              onChange={(e) => setChargeInput(e.target.value)}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#2DD4BF] rounded-lg px-3 py-2 text-xs font-mono font-bold text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
              Notes (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Android 14 FRP, tool used..."
              value={technicianNotes}
              onChange={(e) => setTechnicianNotes(e.target.value)}
              className="w-full bg-[#171A24] border border-[#202533] focus:border-[#5B8DEF] rounded-lg px-3 py-2 text-xs text-white placeholder-gray-500 outline-none"
            />
          </div>
        </div>

        {/* Legal Undertaking Checkbox */}
        <label className="flex items-start gap-2 text-[10px] text-gray-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={declarationAccepted}
            onChange={(e) => setDeclarationAccepted(e.target.checked)}
            className="mt-0.5 accent-[#2DD4BF]"
          />
          <span>
            Customer ID &amp; phone ownership verified. Record will be saved in FRP / Software Police Register.
          </span>
        </label>
      </div>

      {/* Primary Action Button */}
      <button
        type="button"
        onClick={handleAddSoftwareWorkToBill}
        className="w-full bg-[#2DD4BF] hover:bg-[#22bca9] text-[#0F1117] font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
      >
        <PlusCircle size={15} />
        <span>
          Save to FRP Register &amp; Add to Bill
          {parseFloat(chargeInput) > 0 ? ` (₹${parseFloat(chargeInput).toLocaleString('en-IN')})` : ''}
        </span>
      </button>

      <BarcodeScannerModal
        isOpen={isImeiScannerOpen}
        onClose={() => setIsImeiScannerOpen(false)}
        onScanSuccess={(code) => setImei1(code.replace(/\D/g, '').slice(0, 15))}
        title="Scan Device IMEI Barcode"
        helperText="Scan IMEI 1 barcode from phone box or sticker."
      />
    </div>
  );
};
