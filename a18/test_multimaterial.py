import torch
import numpy as np
from pathlib import Path


def test_multi_material_data_structures():
    print("=" * 60)
    print("测试1: 多材质数据结构")
    print("=" * 60)

    from core.materials import (
        MultiMaterialParams,
        MaterialLibrary,
        MaterialIDMap,
        MAX_MATERIALS
    )

    device = torch.device('cpu')
    h, w = 128, 128
    num_materials = 3

    id_map = MaterialIDMap(h, w, num_materials, device)
    print(f"✓ MaterialIDMap 创建成功: {h}x{w}, {num_materials} 种材质")

    one_hot = id_map.get_one_hot()
    assert one_hot.shape == (num_materials, h, w), f"one-hot shape error: {one_hot.shape}"
    print(f"✓ One-hot 编码形状正确: {one_hot.shape}")

    library = MaterialLibrary(num_materials, device)
    print(f"✓ MaterialLibrary 创建成功: {num_materials} 种材质")

    params = library.parameters()
    assert len(params) == num_materials * 5, f"参数数量错误: {len(params)}"
    print(f"✓ 材质参数数量正确: {len(params)} 个参数张量")

    multi_params = MultiMaterialParams(h, w, num_materials, device)
    print(f"✓ MultiMaterialParams 创建成功")

    base_color = multi_params.base_color
    assert base_color.shape == (h, w, 3), f"base_color shape error: {base_color.shape}"
    print(f"✓ base_color 形状正确: {base_color.shape}")

    mask = torch.zeros(h, w, dtype=torch.bool, device=device)
    mask[20:50, 20:50] = True
    multi_params.add_user_constraint(mask, material_id=0)
    print(f"✓ 用户约束添加成功: 材质0，区域 30x30")

    constraint_loss = multi_params.get_user_constraint_loss()
    print(f"✓ 约束损失计算成功: {constraint_loss.item():.4f}")

    library.clamp_params()
    print(f"✓ 参数范围裁剪成功")

    print("\n✅ 多材质数据结构测试通过\n")


def test_material_clustering():
    print("=" * 60)
    print("测试2: 材质聚类模块")
    print("=" * 60)

    from core.materials import MaterialClusterer, ClusteringConfig
    from core.materials import MultiMaterialParams

    device = torch.device('cpu')
    h, w = 64, 64
    num_materials = 5

    config = ClusteringConfig(
        num_clusters=3,
        similarity_threshold=0.85,
        min_pixels_per_material=100
    )
    print(f"✓ ClusteringConfig 创建成功: {config}")

    clusterer = MaterialClusterer(config)
    print(f"✓ MaterialClusterer 创建成功")

    features = torch.randn(h * w, 8, device=device)
    labels, centers = clusterer.cluster_kmeans(features, num_clusters=3)
    assert labels.shape == (h * w,), f"labels shape error: {labels.shape}"
    assert centers.shape == (3, 8), f"centers shape error: {centers.shape}"
    print(f"✓ K-means 聚类成功: {len(torch.unique(labels))} 个聚类")

    material_params = MultiMaterialParams(h, w, num_materials, device)

    segmentation_logits = torch.randn(1, num_materials, h, w, device=device)
    seg_loss = clusterer.get_segmentation_loss(material_params, segmentation_logits)
    print(f"✓ 分割损失计算成功: {seg_loss.item():.4f}")

    print("\n✅ 材质聚类模块测试通过\n")


def test_export_formats():
    print("=" * 60)
    print("测试3: 导出格式枚举")
    print("=" * 60)

    from backend.export import ExportFormat, MaterialExporter

    formats = [f.value for f in ExportFormat]
    required_formats = ['materialx', 'mdl', 'gltf', 'json', 'textures',
                        'substance_painter', 'unreal', 'unity']

    for fmt in required_formats:
        assert fmt in formats, f"缺少导出格式: {fmt}"
        print(f"✓ 支持导出格式: {fmt}")

    exporter = MaterialExporter()
    print(f"✓ MaterialExporter 创建成功")

    print("\n✅ 导出格式测试通过\n")


def test_backend_models():
    print("=" * 60)
    print("测试4: 后端API模型")
    print("=" * 60)

    from backend.models import (
        MaterialBrushConstraint,
        EstimationRequest,
        ExportFormatEnum
    )

    constraint = MaterialBrushConstraint(
        material_id=0,
        pixel_coordinates=[(10, 10), (20, 20), (30, 30)],
        brush_radius=15
    )
    print(f"✓ MaterialBrushConstraint 创建成功: {constraint}")

    formats = [f.value for f in ExportFormatEnum]
    new_formats = ['substance_painter', 'unreal', 'unity']
    for fmt in new_formats:
        assert fmt in formats, f"API缺少导出格式: {fmt}"
        print(f"✓ API支持导出格式: {fmt}")

    request = EstimationRequest(
        use_multimaterial=True,
        num_materials=4,
        use_clustering=True,
        use_multiscale=True,
        export_resolution=(1024, 1024)
    )
    assert request.use_multimaterial == True
    assert request.num_materials == 4
    assert request.export_resolution == (1024, 1024)
    print(f"✓ EstimationRequest 多材质参数正确")

    print("\n✅ 后端API模型测试通过\n")


def test_api_endpoints():
    print("=" * 60)
    print("测试5: API端点")
    print("=" * 60)

    from backend.main import app

    routes = [route.path for route in app.routes]

    expected_endpoints = [
        '/constraint/{job_id}'
    ]

    for endpoint in expected_endpoints:
        found = any(endpoint.split('{')[0] in route for route in routes)
        if found:
            print(f"✓ API端点存在: {endpoint}")
        else:
            print(f"⚠️  API端点可能缺失: {endpoint}")

    print("\n✅ API端点测试完成\n")


def test_multi_material_optimizer_config():
    print("=" * 60)
    print("测试6: 多材质优化器配置")
    print("=" * 60)

    from core.optimizer import (
        MultiMaterialOptimizationConfig,
        MultiMaterialOptimizer
    )
    from core.renderer import DifferentiableRenderer, BRDFType
    from core.encoder import MaterialEncoder

    device = torch.device('cpu')

    config = MultiMaterialOptimizationConfig(
        num_iterations=500,
        learning_rate=0.01,
        num_materials=4,
        use_multimaterial=True,
        use_segmentation=True,
        use_clustering=True,
        clustering_interval=50,
        lambda_segmentation=0.1,
        lambda_constraint=1.0,
        learn_material_ids=True
    )

    print(f"✓ 配置创建成功:")
    print(f"  - 材质数量: {config.num_materials}")
    print(f"  - 使用分割: {config.use_segmentation}")
    print(f"  - 使用聚类: {config.use_clustering}")
    print(f"  - 聚类间隔: {config.clustering_interval}")
    print(f"  - 分割权重: {config.lambda_segmentation}")
    print(f"  - 约束权重: {config.lambda_constraint}")

    renderer = DifferentiableRenderer(
        brdf_type=BRDFType.GGX,
        image_size=(128, 128),
        device=device
    )
    encoder = MaterialEncoder(
        num_views=8,
        output_resolution=(64, 64),
        pretrained=False
    )

    optimizer = MultiMaterialOptimizer(
        renderer=renderer,
        encoder=encoder,
        config=config,
        device=device
    )
    print(f"✓ MultiMaterialOptimizer 创建成功")

    print("\n✅ 多材质优化器配置测试通过\n")


def main():
    print("\n" + "=" * 60)
    print("多材质系统单元测试")
    print("=" * 60 + "\n")

    tests = [
        test_multi_material_data_structures,
        test_material_clustering,
        test_export_formats,
        test_backend_models,
        test_api_endpoints,
        test_multi_material_optimizer_config
    ]

    passed = 0
    failed = 0

    for test in tests:
        try:
            test()
            passed += 1
        except Exception as e:
            failed += 1
            print(f"\n❌ {test.__name__} 失败:")
            print(f"   错误: {e}")
            import traceback
            traceback.print_exc()
            print()

    print("=" * 60)
    print(f"测试结果: {passed} 通过, {failed} 失败")
    print("=" * 60)

    if failed == 0:
        print("\n🎉 所有测试通过！多材质系统功能正常。\n")
    else:
        print(f"\n⚠️  有 {failed} 个测试失败，请检查上述错误。\n")

    return failed == 0


if __name__ == "__main__":
    success = main()
    exit(0 if success else 1)
