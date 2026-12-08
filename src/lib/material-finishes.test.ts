import { describe, expect, it } from 'vitest'
import {
  MATERIAL_FINISH_CATEGORIES,
  emptyMaterialFinishForm,
  hasMaterialIdentifyingInfo,
  materialFinishCategoryLabel,
  materialFinishHeadline,
  validateMaterialFinishForm,
} from './material-finishes'

describe('material finishes helpers', () => {
  it('keeps the MVP category list manageable and labeled', () => {
    expect(MATERIAL_FINISH_CATEGORIES).toHaveLength(12)
    expect(materialFinishCategoryLabel('paint')).toBe('Paint')
    expect(materialFinishCategoryLabel('grout_caulk')).toBe('Grout / Caulk')
    expect(materialFinishCategoryLabel('stain_wood_finish')).toBe('Stain / Wood Finish')
  })

  it('defaults Client Visible ON for fast homeowner-useful records', () => {
    expect(emptyMaterialFinishForm().visibleToClient).toBe(true)
  })

  it('requires category, room, and identifying info OR a photo', () => {
    expect(validateMaterialFinishForm(emptyMaterialFinishForm())).toEqual([
      'category',
      'room_location',
      'identifying_info',
    ])

    expect(
      validateMaterialFinishForm({
        ...emptyMaterialFinishForm(),
        category: 'paint',
        roomLocation: 'Primary Bathroom',
      }),
    ).toEqual(['identifying_info'])

    expect(
      validateMaterialFinishForm(
        {
          ...emptyMaterialFinishForm(),
          category: 'paint',
          roomLocation: 'Primary Bathroom',
        },
        1,
      ),
    ).toEqual([])

    expect(
      validateMaterialFinishForm({
        ...emptyMaterialFinishForm(),
        category: 'paint',
        roomLocation: 'Primary Bathroom',
        productName: 'White Dove',
      }),
    ).toEqual([])
  })

  it('treats brand/color/sku/notes/supplier as identifying info', () => {
    expect(
      hasMaterialIdentifyingInfo({
        productName: '',
        manufacturerBrand: 'Benjamin Moore',
        colorFinish: '',
        productSkuModel: '',
        notes: '',
        supplier: '',
      }),
    ).toBe(true)
    expect(
      hasMaterialIdentifyingInfo({
        productName: '',
        manufacturerBrand: '',
        colorFinish: 'OC-17',
        productSkuModel: '',
        notes: '',
        supplier: '',
      }),
    ).toBe(true)
  })

  it('builds a readable headline for staff and client lists', () => {
    expect(
      materialFinishHeadline({
        category: 'paint',
        manufacturer_brand: 'Benjamin Moore',
        product_name: 'White Dove',
        color_finish: 'OC-17 / Eggshell',
        product_sku_model: null,
      }),
    ).toBe('Benjamin Moore · White Dove · OC-17 / Eggshell')

    expect(
      materialFinishHeadline({
        category: 'tile',
        manufacturer_brand: null,
        product_name: null,
        color_finish: null,
        product_sku_model: null,
      }),
    ).toBe('Tile')
  })
})
