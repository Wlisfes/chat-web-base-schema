import { HttpException, HttpStatus } from '@nestjs/common'
import * as Excel from 'exceljs'

/** 解析后的一行。列名按 COLUMN_1、COLUMN_2 递增。 */
export type ExcelRow = Record<string, string>

/** 表格解析结果。header 表示第一行是否被识别成表头。 */
export interface ExcelParseResult {
    header: boolean
    total: number
    list: ExcelRow[]
}

/** 生成表格时的列定义。不传 columns 时按数据字段原样输出。 */
export interface ExcelWriteColumn {
    header?: string
    key: string
    width?: number
}

/** 单元格值转成文本。富文本取展示文本，公式取计算结果。 */
function excelCellText(value: Excel.CellValue): string {
    if (value === null || value === undefined) {
        return ''
    }
    if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') {
        return value.text
    }
    if (typeof value === 'object' && 'result' in value) {
        return excelCellText(value.result as Excel.CellValue)
    }
    return String(value)
}

/** 解析 Excel 工作簿第一张表。打不开时抛出文件解析失败。 */
export async function parseExcelSheet(buffer: Buffer, max?: number): Promise<ExcelParseResult> {
    try {
        const excel = new Excel.Workbook()
        await excel.xlsx.load(buffer as unknown as Excel.Buffer)
        const sheet = excel.getWorksheet(1)
        const jsonData: ExcelRow[] = []
        sheet?.eachRow({ includeEmpty: false }, row => {
            const rowData: ExcelRow = {}
            row.eachCell((cell, colNumber) => {
                rowData[`COLUMN_${colNumber}`] = excelCellText(cell.value)
            })
            jsonData.push(rowData)
        })
        const data: ExcelParseResult = {
            header: jsonData.length > 0,
            total: jsonData.length,
            list: jsonData
        }
        if (max && data.total > max) {
            return { ...data, list: data.list.slice(0, max) }
        }
        return data
    } catch {
        throw new HttpException('文件解析失败', HttpStatus.INTERNAL_SERVER_ERROR)
    }
}

/** 默认行高。表头和数据行都用这个高度。 */
const EXCEL_DEFAULT_ROW_HEIGHT = 20
/** 表头默认字号。 */
const EXCEL_HEADER_FONT_SIZE = 12
/** 表头默认浅灰背景。比 D9D9D9 再淡一档。 */
const EXCEL_HEADER_FILL = 'F2F2F2'

/** 把 JSON 行写成 xlsx。columns 决定列头、字段和宽度。行高默认 20，表头默认 12 号加粗、淡灰底。 */
export async function writeExcelSheet(
    jsonData: Array<Record<string, any>>,
    option: { columns?: ExcelWriteColumn[] } = {}
): Promise<Buffer> {
    try {
        const excel = new Excel.Workbook()
        const sheet = excel.addWorksheet('Sheet1', {
            properties: { defaultRowHeight: EXCEL_DEFAULT_ROW_HEIGHT }
        })
        const columns = option.columns ?? []
        sheet.columns = columns
        sheet.addRows(jsonData)
        // 按列数取单元格。eachCell 扫不到空列，数据列的垂直居中不会写进去。
        const columnCount = Math.max(columns.length, sheet.columnCount, 1)
        const header = sheet.getRow(1)
        header.height = EXCEL_DEFAULT_ROW_HEIGHT
        for (let index = 1; index <= columnCount; index += 1) {
            const cell = header.getCell(index)
            cell.font = { name: 'Calibri', size: EXCEL_HEADER_FONT_SIZE, bold: true }
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: EXCEL_HEADER_FILL }
            }
            cell.alignment = { vertical: 'middle', horizontal: 'left' }
        }
        sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            row.height = EXCEL_DEFAULT_ROW_HEIGHT
            if (rowNumber === 1) {
                return
            }
            for (let index = 1; index <= columnCount; index += 1) {
                row.getCell(index).alignment = { vertical: 'middle', horizontal: 'left' }
            }
        })
        return Buffer.from(await excel.xlsx.writeBuffer())
    } catch {
        throw new HttpException('JSON转换失败', HttpStatus.INTERNAL_SERVER_ERROR)
    }
}
