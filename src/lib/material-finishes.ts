/** Materials & Finishes — categories, labels, and lightweight validation. */

export const MATERIAL_FINISH_CATEGORIES = [
  'paint',
  'cabinets',
  'countertops',
  'tile',
  'grout_caulk',
  'flooring',
  'stain_wood_finish',
  'plumbing_fixtures',
  'lighting_electrical',
  'hardware',
  'exterior_finish',
  'other',
] as const

export type MaterialFinishCategory = (typeof MATERIAL_FINISH_CATEGORIES)[number]

export const MATERIAL_FINISH_MAX_PHOTOS = 20

export type MaterialFinishFormInput = {
  category: MaterialFinishCategory | ''
  roomLocation: string
  productName: string
  manufacturerBrand: string
  colorFinish: string
  productSkuModel: string
  supplier: string
  notes: string
  visibleToClient: boolean
}

export type MaterialFinishValidationError =
  | 'category'
  | 'room_location'
  | 'identifying_info'

export function materialFinishCategoryLabel(category: MaterialFinishCategory | string): string {
  switch (category) {
    case 'paint':
      return 'Paint'
    case 'cabinets':
      return 'Cabinets'
    case 'countertops':
      return 'Countertops'
    case 'tile':
      return 'Tile'
    case 'grout_caulk':
      return 'Grout / Caulk'
    case 'flooring':
      return 'Flooring'
    case 'stain_wood_finish':
      return 'Stain / Wood Finish'
    case 'plumbing_fixtures':
      return 'Plumbing Fixtures'
    case 'lighting_electrical':
      return 'Lighting / Electrical'
    case 'hardware':
      return 'Hardware'
    case 'exterior_finish':
      return 'Exterior Finish'
    case 'other':
      return 'Other'
    default:
      return category
  }
}

export function emptyMaterialFinishForm(): MaterialFinishFormInput {
  return {
    category: '',
    roomLocation: '',
    productName: '',
    manufacturerBrand: '',
    colorFinish: '',
    productSkuModel: '',
    supplier: '',
    notes: '',
    visibleToClient: true,
  }
}

function trim(value: string | null | undefined): string {
  return (value ?? '').trim()
}

export function hasMaterialIdentifyingInfo(
  input: Pick<
    MaterialFinishFormInput,
    'productName' | 'manufacturerBrand' | 'colorFinish' | 'productSkuModel' | 'notes' | 'supplier'
  >,
  photoCount = 0,
): boolean {
  return Boolean(
    trim(input.productName) ||
      trim(input.manufacturerBrand) ||
      trim(input.colorFinish) ||
      trim(input.productSkuModel) ||
      trim(input.supplier) ||
      trim(input.notes) ||
      photoCount > 0,
  )
}

export function validateMaterialFinishForm(
  input: MaterialFinishFormInput,
  photoCount = 0,
): MaterialFinishValidationError[] {
  const errors: MaterialFinishValidationError[] = []
  if (!input.category || !MATERIAL_FINISH_CATEGORIES.includes(input.category)) {
    errors.push('category')
  }
  if (!trim(input.roomLocation)) errors.push('room_location')
  if (!hasMaterialIdentifyingInfo(input, photoCount)) errors.push('identifying_info')
  return errors
}

export function materialFinishHeadline(row: {
  product_name?: string | null
  manufacturer_brand?: string | null
  color_finish?: string | null
  product_sku_model?: string | null
  category: string
}): string {
  const parts = [row.manufacturer_brand, row.product_name, row.color_finish, row.product_sku_model]
    .map((part) => trim(part))
    .filter(Boolean)
  if (parts.length) return parts.join(' · ')
  return materialFinishCategoryLabel(row.category)
}
