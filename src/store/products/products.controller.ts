import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import {
  CurrentUser,
  RequestUser,
} from 'src/common/decorator/currentUser.decorator';
import { Public, Roles } from 'src/common/decorator/rolesDecorator';
import { AuthGuard } from 'src/common/guards/auth/auth.guard';
import { extractMultipartJsonPayload } from 'src/common/utils/parseJsonPayload';
import { CreateProductDto } from '../dto/create-product.dto';
import { DeleteProductImagesDto } from '../dto/delete-product-images.dto';
import { ProductListQueryDto } from '../dto/product-list-query.dto';
import { UpdateProductDto } from '../dto/update-product.dto';
import { UpdateProductStatusDto } from '../dto/update-product-status.dto';
import { UpdateProductStockDto } from '../dto/update-product-stock.dto';
import { UploadProductImagesDto } from '../dto/upload-product-images.dto';
import { ReviewsService } from 'src/reviews/reviews.service';
import { StoreProductsService } from './products.service';

const productImageMulterOptions = {
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max per file
    files: 10,
  },
  fileFilter: (
    _req: any,
    file: Express.Multer.File,
    callback: (error: Error | null, acceptFile: boolean) => void,
  ) => {
    const allowedMimes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
    ];
    if (allowedMimes.includes(file.mimetype)) {
      callback(null, true);
    } else {
      callback(
        new BadRequestException(
          `Invalid file type '${file.mimetype}'. Only JPG, PNG, WEBP, and GIF images are allowed.`,
        ),
        false,
      );
    }
  },
};

@ApiTags('Store - Products')
@ApiBearerAuth('bearer')
@UseGuards(AuthGuard)
@Controller('products')
export class StoreProductsController {
  constructor(
    private readonly productsService: StoreProductsService,
    private readonly reviewsService: ReviewsService,
  ) {}

  @Post()
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FilesInterceptor('images', 10, productImageMulterOptions))
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Create product (SKU auto-generated in backend, multipart images supported)',
  })
  @ApiBody({
    description: 'Create Product payload with optional direct image file uploads to Cloudinary',
    schema: {
      type: 'object',
      properties: {
        data: {
          type: 'string',
          description: 'JSON string of CreateProductDto',
          example: JSON.stringify(
            {
              categoryId: '2e6d4ef0-71e5-4e1c-8fcb-2cfd4a8c8ed6',
              name: 'Elite Pro Central Vacuum Unit',
              model: 'S900-PRO',
              summary: 'Heavy duty central vacuum system',
              description: 'Heavy duty central vacuum system with dual stage motor and advanced filtration',
              priceUsd: 899.99,
              quantity: 25,
              taxable: true,
              isFeatured: true,
            },
            null,
            2,
          ),
        },
        images: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
          description: 'Direct image files to upload to Cloudinary',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Product successfully created' })
  @ApiResponse({ status: 400, description: 'Invalid input payload' })
  @ApiResponse({ status: 404, description: 'Category not found' })
  async createProduct(
    @Body() rawBody: any,
    @UploadedFiles() files?: Array<Express.Multer.File>,
    @CurrentUser() user?: RequestUser,
  ) {
    const payload = extractMultipartJsonPayload<CreateProductDto>(rawBody);
    const dto = plainToInstance(CreateProductDto, payload);
    await validateOrReject(dto, {
      whitelist: true,
      forbidNonWhitelisted: false,
    });
    return this.productsService.createProduct(dto, files, user);
  }

  @Get()
  @Public()
  @ApiOperation({
    summary:
      'List published products with search, dynamic category, price ranges, availability, sorting and pagination',
  })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of active products returned',
  })
  listProducts(
    @Query() query: ProductListQueryDto,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.productsService.listProducts(query, user);
  }

  @Get('admin/list')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Admin list all products (Draft, Active, Archived) with full filters',
  })
  @ApiResponse({
    status: 200,
    description: 'Admin full visibility product list',
  })
  getAdminProducts(
    @Query() query: ProductListQueryDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.getAdminProducts(query, user);
  }

  @Get(':id/my-review')
  @Roles('CUSTOMER')
  @ApiOperation({ summary: 'Customer: Get own review for this product (by UUID, SKU, or Model) by token' })
  @ApiResponse({ status: 200, description: 'Own product review status and payload' })
  getMyProductReview(
    @Param('id') id: string,
    @CurrentUser() user: RequestUser,
  ) {
    return this.reviewsService.getMyProductReview(id, user);
  }

  @Get(':id/reviews')
  @Public()
  @ApiOperation({
    summary:
      'Paginated published reviews for a product (by UUID or SKU) with rating summary',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 10 })
  @ApiQuery({
    name: 'rating',
    required: false,
    example: 5,
    description: 'Filter by star rating (1-5)',
  })
  @ApiResponse({ status: 200, description: 'Product reviews returned' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  getProductReviews(
    @Param('id') id: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('rating') rating?: number,
  ) {
    return this.productsService.getProductReviews(id, { page, limit, rating });
  }

  @Get(':id')
  @Public()
  @ApiOperation({
    summary:
      'Get product details by UUID or unique SKU (includes review summary + reviews)',
  })
  @ApiQuery({
    name: 'reviewsLimit',
    required: false,
    example: 20,
    description:
      'How many published reviews to embed in the details payload (1-100, default 20). Use GET /products/:id/reviews to page beyond this.',
  })
  @ApiResponse({ status: 200, description: 'Product details returned' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  getProductById(
    @Param('id') id: string,
    @Query('reviewsLimit') reviewsLimit?: number,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.productsService.getProductById(id, user, reviewsLimit);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @UseInterceptors(FilesInterceptor('images', 10, productImageMulterOptions))
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary:
      'Unified Update Product: edit fields, upload new images to Cloudinary, or delete existing images via deleteImageIds (Admin only)',
  })
  @ApiBody({
    description: 'Update Product payload with optional image modifications',
    schema: {
      type: 'object',
      properties: {
        data: {
          type: 'string',
          description: 'JSON string of UpdateProductDto',
          example: JSON.stringify(
            {
              name: 'Updated Elite Pro Central Vacuum Unit',
              priceUsd: 949.99,
              quantity: 20,
              taxable: true,
              isFeatured: true,
              deleteImageIds: [],
            },
            null,
            2,
          ),
        },
        images: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
          description: 'Additional direct image files to upload to Cloudinary',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Product successfully updated' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async updateProduct(
    @Param('id') id: string,
    @Body() rawBody: any,
    @UploadedFiles() files?: Array<Express.Multer.File>,
    @CurrentUser() user?: RequestUser,
  ) {
    const payload = extractMultipartJsonPayload<UpdateProductDto>(rawBody);
    const dto = plainToInstance(UpdateProductDto, payload);
    await validateOrReject(dto, {
      whitelist: true,
      forbidNonWhitelisted: false,
    });
    return this.productsService.updateProduct(id, dto, files, user);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Delete product (permanently removes S3 images if unpurchased, or safely archives if orders exist)',
  })
  @ApiResponse({
    status: 200,
    description: 'Product deleted/archived successfully',
  })
  @ApiResponse({ status: 404, description: 'Product not found' })
  deleteProduct(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.productsService.deleteProduct(id, user);
  }

  @Patch(':id/status')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Quick update product status & availability (Admin only)',
  })
  @ApiResponse({ status: 200, description: 'Product status updated' })
  updateProductStatus(
    @Param('id') id: string,
    @Body() dto: UpdateProductStatusDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.updateProductStatus(id, dto, user);
  }

  @Patch(':id/stock')
  @Roles('ADMIN')
  @ApiOperation({
    summary:
      'Quick update inventory stock count with automatic availability adjustment (Admin only)',
  })
  @ApiResponse({ status: 200, description: 'Product stock updated' })
  updateProductStock(
    @Param('id') id: string,
    @Body() dto: UpdateProductStockDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.updateProductStock(id, dto, user);
  }

  @Post(':id/images')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FilesInterceptor('images', 10, productImageMulterOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Upload one or more images for a specific product directly to Cloudinary (Admin only)',
  })
  @ApiBody({
    description: 'Upload product images with optional alt text and primary flag',
    schema: {
      type: 'object',
      properties: {
        images: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
          description:
            'Image files (JPG, PNG, WEBP, GIF, max 10MB each, up to 10 files)',
        },
        alt: {
          type: 'string',
          description: 'Optional custom alt text for uploaded images',
          example: 'Side profile view',
        },
        isPrimary: {
          type: 'boolean',
          description: 'Set the first uploaded image as primary product image',
          example: false,
        },
      },
      required: ['images'],
    },
  })
  @ApiResponse({ status: 201, description: 'Images uploaded successfully' })
  @ApiResponse({ status: 400, description: 'No image files provided or invalid file format' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  uploadProductImages(
    @Param('id') id: string,
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() dto: UploadProductImagesDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.uploadProductImages(id, files, dto, user);
  }

  @Delete(':id/images')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Delete multiple product images by IDs (removes from DB & S3)',
  })
  @ApiResponse({ status: 200, description: 'Images deleted successfully' })
  deleteProductImages(
    @Param('id') id: string,
    @Body() dto: DeleteProductImagesDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.deleteProductImages(id, dto.imageIds, user);
  }

  @Delete(':id/images/:imageId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Delete single product image by ID (removes from DB & S3)',
  })
  @ApiResponse({ status: 200, description: 'Image deleted successfully' })
  deleteSingleProductImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.deleteProductImages(id, [imageId], user);
  }
}
